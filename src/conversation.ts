/**
 * Talk2TM — Canal de Mensagens Bilateral (Fase 4)
 * Conecta a engine de mensagens ultra-rápida (com suporte offline IndexedDB e exclusão local) à conversationId.
 */

import { Conversation, Room } from './types';

/**
 * Gera um ID de conversa determinístico ordenando os identificadores dos dois participantes.
 * Garante que ambos participantes usem sempre o mesmo ID de canal bilateral.
 */
export function buildDeterministicConversationId(id1: string, id2: string): string {
  const sorted = [id1.trim(), id2.trim()].sort();
  return `conv_${sorted[0]}_${sorted[1]}`;
}

/**
 * Gera o ID canônico da conversa bilateral a partir dos UIDs do Firebase Auth.
 */
export function buildUidConversationId(uidA: string, uidB: string): string {
  return buildDeterministicConversationId(uidA, uidB);
}

/**
 * Converte um objeto Conversation para compatibilidade com o modelo de visualização Room.
 */
export function conversationToRoom(conv: Conversation): Room {
  return {
    roomId: conv.conversationId,
    participantA: conv.participantA,
    participantAName: conv.displayNameA,
    participantB: conv.participantB,
    participantBName: conv.displayNameB,
    lastReadA: conv.lastReadA || null,
    lastReadB: conv.lastReadB || null,
    lastRead: {
      [conv.displayNameA]: conv.lastReadA || '',
      [conv.displayNameB]: conv.lastReadB || '',
      [conv.participantA]: conv.lastReadA || '',
      [conv.participantB]: conv.lastReadB || '',
    },
    createdAt: conv.createdAt,
    lastActivity: conv.updatedAt,
  };
}
