import { TaskStatus, ConsultationType } from './types';
import { TASK_TYPES as WORK_FIELD_TASK_TYPES } from './config/workFields';

export const STATUS_LABELS: Record<TaskStatus, string> = {
  consultation: '상담',
  contract: '계약',
  preparation: '서류준비',
  submission: '접수',
  supplement: '보완',
  completion: '완료'
};

export const CONSULTATION_TYPE_LABELS: Record<ConsultationType, string> = {
  phone: '전화상담',
  kakao: '카톡상담',
  sms: '문자상담',
  email: '이메일상담'
};

export const TASK_TYPES = WORK_FIELD_TASK_TYPES;
