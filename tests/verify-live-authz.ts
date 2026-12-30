/**
 * Talk2TM — Verificação Não-Destrutiva de Autorização em Produção
 *
 * Executa leituras legítimas de duas contas de teste configuradas via variáveis
 * de ambiente e testa rejeições estritas (permission-denied) diretamente contra
 * o servidor Firestore publicado, SEM gravar nenhum documento em produção.
 *
 * Variáveis obrigatórias:
 * - LIVE_AUTHZ_EMAIL_A, LIVE_AUTHZ_PASS_A
 * - LIVE_AUTHZ_EMAIL_B, LIVE_AUTHZ_PASS_B
 * Opcional:
 * - LIVE_AUTHZ_ROOM (padrão: 'truman-maezinha')
 */

import * as fs from 'fs';
import * as path from 'path';
import { initializeApp, getApps } from 'firebase/app';
import { getAuth, signInWithEmailAndPassword, signOut } from 'firebase/auth';
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';

function getFirebaseConfig() {
  const configPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
  return JSON.parse(fs.readFileSync(configPath, 'utf8'));
}

function getRequiredEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Variável de ambiente obrigatória ausente: ${name}`);
  }
  return value;
}

async function expectPermissionDenied(label: string, op: Promise<unknown>): Promise<void> {
  try {
    await op;
    throw new Error(`ESPERAVA permission-denied em "${label}", mas a operação foi permitida!`);
  } catch (err: any) {
    const code = String(err?.code || '');
    const msg = String(err?.message || '');
    if (code === 'permission-denied' || msg.includes('PERMISSION_DENIED') || msg.includes('Missing or insufficient permissions')) {
      console.log(`  ✔ Bloqueado pelo servidor (permission-denied): ${label}`);
      return;
    }
    throw err;
  }
}

async function main(): Promise<void> {
  const emailA = getRequiredEnv('LIVE_AUTHZ_EMAIL_A');
  const passA = getRequiredEnv('LIVE_AUTHZ_PASS_A');
  const emailB = getRequiredEnv('LIVE_AUTHZ_EMAIL_B');
  const passB = getRequiredEnv('LIVE_AUTHZ_PASS_B');
  const roomId = process.env.LIVE_AUTHZ_ROOM?.trim() || 'truman-maezinha';

  const cfg = getFirebaseConfig();
  const app = getApps().length ? getApps()[0] : initializeApp(cfg);
  const auth = getAuth(app);
  const db = getFirestore(app);

  console.log(`Verificando regras publicadas no projeto: ${cfg.projectId}...`);

  // 1. Conta A acede à sala configurada (somente leitura)
  const resA = await signInWithEmailAndPassword(auth, emailA, passA);
  const uidA = resA.user.uid;
  try {
    const roomSnapA = await getDoc(doc(db, 'rooms', roomId));
    if (!roomSnapA.exists()) {
      console.warn(`  ⚠ rooms/${roomId} ainda não existe no servidor, mas leitura get foi permitida.`);
    }
    await getDocs(query(collection(db, 'messages'), where('room', '==', roomId), limit(5)));
    console.log(`  ✔ Conta A (${uidA}) acedeu a rooms/${roomId} e mensagens normalmente`);
  } catch (err: any) {
    throw new Error(
      `Falha ao ler rooms/${roomId} ou /messages como Conta A (${err?.code || err?.message}). ` +
      'Verifique se o firestore.rules atual já foi publicado no projeto (ex.: firebase deploy --only firestore:rules).'
    );
  }

  // 2. Conta B acede à sala configurada (somente leitura)
  await signOut(auth);
  const resB = await signInWithEmailAndPassword(auth, emailB, passB);
  const uidB = resB.user.uid;
  const roomSnapB = await getDoc(doc(db, 'rooms', roomId));
  if (!roomSnapB.exists()) {
    console.warn(`  ⚠ rooms/${roomId} ainda não existe no servidor para Conta B, mas leitura get foi permitida.`);
  }
  await getDocs(query(collection(db, 'messages'), where('room', '==', roomId), limit(5)));
  console.log(`  ✔ Conta B (${uidB}) acedeu a rooms/${roomId} e mensagens normalmente`);

  // 3. Rejeições em tempo real (nenhum dado é gravado no servidor)
  const nowIso = new Date().toISOString();

  await expectPermissionDenied(
    'Falsificação de senderId em /messages',
    setDoc(doc(db, 'messages', `probe_spoof_${Date.now()}`), {
      messageId: `probe_spoof_${Date.now()}`,
      room: roomId,
      sender: 'ContaA',
      senderId: uidA, // logado como Conta B tentando falsificar Conta A
      text: 'Spoof probe',
      clientId: 'cli_probe',
      createdAt: nowIso,
      status: 'synced',
    })
  );

  await expectPermissionDenied(
    'Leitura de conversa bilateral de terceiros A-B por utilizador externo C',
    getDocs(collection(db, 'conversations', 'conv_fakeA_fakeB', 'messages'))
  );

  await expectPermissionDenied(
    'Criação de conversa com participantA == participantB (sem 2 identidades distintas)',
    setDoc(doc(db, 'conversations', `conv_${uidB}_${uidB}`), {
      conversationId: `conv_${uidB}_${uidB}`,
      participantA: uidB,
      participantB: uidB,
      talk2tmIdA: 'TM-AAAA-2222',
      talk2tmIdB: 'TM-AAAA-2222',
      displayNameA: 'A',
      displayNameB: 'B',
      createdAt: nowIso,
      updatedAt: nowIso,
    })
  );

  await expectPermissionDenied(
    'Leitura ampla/terceiro de convites em /conversationInvites',
    getDocs(query(collection(db, 'conversationInvites'), where('toUid', '==', 'uid_terceiro_qualquer')))
  );

  await expectPermissionDenied(
    'Alteração de sala não autorizada em /rooms',
    updateDoc(doc(db, 'rooms', 'sala_inexistente_terceiro'), {
      participantA: uidB,
    })
  );

  await expectPermissionDenied(
    'Gravação de users/{uid} pertencente a outro utilizador',
    setDoc(doc(db, 'users', 'uid_outro_utilizador'), {
      uid: 'uid_outro_utilizador',
      talk2tmId: 'TM-ZZZZ-9999',
      createdAt: nowIso,
    })
  );

  await signOut(auth);
  console.log('\n\x1b[32m✔ Verificação ao vivo no Firestore concluída com 100% de aprovação (zero poluição de dados).\x1b[0m');
  process.exit(0);
}

main().catch((err) => {
  console.error('\x1b[31m✖ Falha na verificação ao vivo:\x1b[0m', err);
  process.exit(1);
});
