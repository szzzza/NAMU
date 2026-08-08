import { TaskStatus, ConsultationType } from './types';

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

export const TASK_TYPES = ['출입국(VISA)', '인허가', '기업인증', '토지보상', '기타'] as const;
