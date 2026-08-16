/**
 * 框选与拖拽负载的纯函数：
 * - 矩形相交判定 + 框选命中集合（可单测）
 * - 拖拽负载编解码（选中的多个插件一起拖到分组按钮）
 */

/** 视口坐标系矩形。 */
export interface BoxRect {
  left: number
  top: number
  right: number
  bottom: number
}

/** 两个矩形是否相交（边界相切不算命中，方便贴边取消）。 */
export function boxesIntersect(a: BoxRect, b: BoxRect): boolean {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top
}

/**
 * 框选命中的行 id 集合。
 * @param rowRects - 每行的 leafId 与视口矩形（调用方从 DOM 量取）。
 * @param box - 框选矩形（视口坐标）。
 */
export function rowsInBox(rowRects: Array<{ id: string; rect: BoxRect }>, box: BoxRect): string[] {
  return rowRects.filter(row => boxesIntersect(row.rect, box)).map(row => row.id)
}

/** 拖拽负载：选中的多个插件一起携带。 */
export function dragPayload(ids: ReadonlyArray<string>): string {
  return JSON.stringify({ ids: [...ids] })
}

/**
 * 解析拖拽负载：JSON {ids:[...]}，兼容旧的裸 leafId 格式。
 * 非法输入返回空数组（调用方直接忽略）。
 */
export function parseDragPayload(text: string): string[] {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed === 'object' && parsed !== null && Array.isArray((parsed as { ids?: unknown }).ids)) {
      return ((parsed as { ids: unknown[] }).ids).filter((id): id is string => typeof id === 'string')
    }
  } catch {
    // 非 JSON：按旧格式（单个 leafId）处理
  }
  return text.length > 0 ? [text] : []
}
