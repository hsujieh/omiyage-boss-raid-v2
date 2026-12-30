export const JOBS = [
  '英雄',
  '聖騎士',
  '黑騎士',
  '火毒大魔導士',
  '冰雷大魔導士',
  '主教',
  '神射手',
  '箭神',
  '夜使者',
  '暗影神偷',
  '拳霸',
  '槍神',
  '聖魂劍士',
  '烈焰巫師',
  '破風使者',
  '暗夜行者',
  '閃雷悍將',
] as const

export type JobName = (typeof JOBS)[number]

export function isJobName(value: string): value is JobName {
  return (JOBS as readonly string[]).includes(value)
}
