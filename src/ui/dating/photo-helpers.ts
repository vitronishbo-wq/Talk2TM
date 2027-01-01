import { t } from '../../i18n';
import {
  DatingPhotoError,
  isStorageActivationErrorCode,
  isStorageProvenUnavailable,
  type StorageAvailabilityResult,
} from '../../media/photo';
import type { PendingPhotoUploadRecord } from '../../types';

export function mapDatingPhotoError(err: unknown): string {
  const code = err instanceof DatingPhotoError ? err.code : '';
  const msg = err instanceof Error ? err.message : String(err || '');
  const key = code || msg;
  if (key === 'PHOTO_UNSUPPORTED_TYPE' || msg.startsWith('PHOTO_UNSUPPORTED_TYPE')) {
    return t('dating.photoErrType');
  }
  if (key === 'PHOTO_DIMENSIONS_TOO_SMALL' || msg.startsWith('PHOTO_DIMENSIONS_TOO_SMALL')) {
    return t('dating.photoErrDimensions');
  }
  if (
    key === 'PHOTO_FILE_TOO_LARGE' ||
    key === 'PHOTO_COMPRESSION_EXCEEDED_LIMIT' ||
    msg.startsWith('PHOTO_FILE_TOO_LARGE') ||
    msg.startsWith('PHOTO_COMPRESSION_EXCEEDED_LIMIT')
  ) {
    return t('dating.photoErrSize');
  }
  if (
    key === 'WEBP_ENCODE_UNSUPPORTED' ||
    key === 'CANVAS_UNSUPPORTED' ||
    key === 'IMAGE_PROCESSING_UNSUPPORTED' ||
    key === 'IMAGE_DECODE_FAILED' ||
    msg.startsWith('WEBP_ENCODE_UNSUPPORTED') ||
    msg.startsWith('CANVAS_UNSUPPORTED') ||
    msg.startsWith('IMAGE_PROCESSING_UNSUPPORTED') ||
    msg.startsWith('IMAGE_DECODE_FAILED')
  ) {
    return t('dating.photoErrUnsupported');
  }
  if (key === 'STORAGE_UNAVAILABLE' || msg.startsWith('STORAGE_UNAVAILABLE')) {
    return t('dating.photoErrStorageUnavailable');
  }
  if (key === 'STORAGE_QUOTA_EXCEEDED' || msg.startsWith('STORAGE_QUOTA_EXCEEDED')) {
    return t('dating.photoErrQuotaExceeded');
  }
  if (key === 'STORAGE_SPARK_PLAN_REQUIRED' || msg.startsWith('STORAGE_SPARK_PLAN_REQUIRED')) {
    return t('dating.photoErrSparkPlan');
  }
  if (key === 'STORAGE_API_DISABLED' || msg.startsWith('STORAGE_API_DISABLED')) {
    return t('dating.photoErrApiDisabled');
  }
  if (key === 'STORAGE_TEMPORARILY_UNAVAILABLE' || msg.startsWith('STORAGE_TEMPORARILY_UNAVAILABLE')) {
    return t('dating.photoErrTempUnavailable');
  }
  if (key === 'STORAGE_UPLOAD_TIMEOUT' || msg.startsWith('STORAGE_UPLOAD_TIMEOUT')) {
    return t('dating.photoErrTimeout');
  }
  if (key === 'STORAGE_UPLOAD_ABORTED' || msg.startsWith('STORAGE_UPLOAD_ABORTED')) {
    return t('dating.photoErrAborted');
  }
  if (key === 'NETWORK_OFFLINE' || msg.startsWith('NETWORK_OFFLINE')) {
    return t('dating.photoErrOffline');
  }
  if (key === 'STORAGE_PERMISSION_DENIED' || msg.startsWith('STORAGE_PERMISSION_DENIED')) {
    return t('dating.photoErrPermission');
  }
  if (key === 'STORAGE_UPLOAD_FAILED' || msg.startsWith('STORAGE_UPLOAD_FAILED')) {
    return t('dating.photoErrUploadFailed');
  }
  return msg || t('app.unexpectedError');
}

export function isDatingServiceProvenUnavailableForRecord(
  storageHealth: StorageAvailabilityResult | null,
  record?: PendingPhotoUploadRecord | null
): boolean {
  if (isStorageProvenUnavailable(storageHealth)) {
    return true;
  }
  return (
    isStorageActivationErrorCode(record?.errorCode) ||
    record?.errorCode === 'STORAGE_QUOTA_EXCEEDED'
  );
}

export function resolveDatingPhotoFailureReason(
  storageHealth: StorageAvailabilityResult | null,
  record: PendingPhotoUploadRecord
): string {
  if (record.errorCode) {
    return mapDatingPhotoError(record.errorCode);
  }
  if (storageHealth?.errorCode) {
    return mapDatingPhotoError(storageHealth.errorCode);
  }
  return record.errorMessage || t('dating.photoErrUploadFailed');
}
