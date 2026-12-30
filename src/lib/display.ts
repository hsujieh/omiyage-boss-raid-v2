/** 顯示成「LINE名稱-等級 職業」，例如「徐晨捷-175 黑騎士」 */
export function characterLabel(
  lineName: string,
  level: number,
  job: string,
): string {
  return `${lineName}-${level} ${job}`
}
