// 人物信息弹窗：点击节点后弹出，展示此人的全部信息（含父母、配偶、子女）
// canEdit 为 true 时显示编辑/添加子女/删除按钮，否则只读
// 说明：父母、配偶、子女都从 marriages 里推导，兼容示例数据里没写 fatherId/motherId 的情况
import { useEffect, useRef, useState } from 'react'

export default function PersonDetail({
  person,
  persons = [],
  marriages = [],
  canEdit,
  readonlyText,
  landscape,
  onClose,
  onEdit,
  onDelete,
  onAddChild,
  onAddSpouse,
}) {
  if (!person) return null

  // 手机上点节点后浏览器会补发一次「幽灵点击」，落在遮罩上会把刚弹出的窗口立刻关掉。
  // 这里要求：必须是「在遮罩空白处按下 → 再抬起」，并且距打开超过 600ms，才允许关闭
  const openedAt = useRef(Date.now())
  const pressedOnOverlay = useRef(false)
  // 打开后的 350ms 内整个弹窗不接收触摸，彻底挡住紧跟而来的幽灵点击（连 ✕ 也挡）
  const [interactive, setInteractive] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setInteractive(true), 350)
    return () => clearTimeout(timer)
  }, [])
  const handleOverlayPointerDown = (e) => {
    pressedOnOverlay.current = e.target === e.currentTarget
  }
  const handleOverlayClick = (e) => {
    if (e.target !== e.currentTarget) return
    if (!pressedOnOverlay.current) return
    pressedOnOverlay.current = false
    if (Date.now() - openedAt.current < 600) return
    onClose?.()
  }

  const byId = {}
  persons.forEach((p) => {
    byId[p.id] = p
  })

  // 父母：先看此人挂在谁的婚姻下，再看人物自身的 fatherId / motherId
  const parentMarriage = marriages.find((m) => (m.children || []).includes(person.id))
  const fatherId = parentMarriage?.husbandId || person.fatherId || ''
  const motherId = parentMarriage?.wifeId || person.motherId || ''

  // 此人的所有婚姻：配偶 + 子女
  const ownMarriages = marriages.filter(
    (m) => m.husbandId === person.id || m.wifeId === person.id
  )
  const spouses = ownMarriages
    .map((m) => byId[m.husbandId === person.id ? m.wifeId : m.husbandId])
    .filter(Boolean)
  const children = []
  ownMarriages.forEach((m) => {
    ;(m.children || []).forEach((cid) => {
      const child = byId[cid]
      if (child && !children.some((c) => c.id === cid)) children.push(child)
    })
  })

  const years = [person.birth, person.death].filter(Boolean).join(' - ')
  const nameOf = (id) => (id && byId[id] ? byId[id].name : '')

  return (
    <div
      className={`modal-overlay ${landscape ? 'is-landscape' : ''} ${interactive ? '' : 'no-touch'}`}
      onPointerDown={handleOverlayPointerDown}
      onClick={handleOverlayClick}
    >
      <div className="person-modal" onClick={(e) => e.stopPropagation()}>
        <div className="detail-header">
          <h2>{person.name}</h2>
          <button className="btn-close" onClick={onClose}>✕</button>
        </div>

        <div className="detail-body">
          <div className="detail-row">
            <span className="label">性别</span>
            <span className="value">{person.gender || '未知'}</span>
          </div>
          <div className="detail-row">
            <span className="label">世代</span>
            <span className="value">第 {person.generation || 1} 世</span>
          </div>
          <div className="detail-row">
            <span className="label">字/辈分</span>
            <span className="value">{person.zi || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">生卒</span>
            <span className="value">
              {years ? `${years} ` : '未知 '}
              {person.death ? '' : '（在世）'}
            </span>
          </div>
          <div className="detail-row">
            <span className="label">父亲</span>
            <span className="value">{nameOf(fatherId) || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">母亲</span>
            <span className="value">{nameOf(motherId) || '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">配偶</span>
            <span className="value">{spouses.length ? spouses.map((p) => p.name).join('、') : '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">子女</span>
            <span className="value">{children.length ? children.map((p) => p.name).join('、') : '—'}</span>
          </div>
          <div className="detail-row">
            <span className="label">事迹</span>
            <span className="value">{person.note || '—'}</span>
          </div>
        </div>

        {canEdit ? (
          <div className="modal-actions">
            <button className="btn-edit" onClick={() => onEdit?.(person)}>
              编辑此人
            </button>
            <button className="btn-add-child" onClick={() => onAddChild?.(person)}>
              + 添加子女
            </button>
            <button className="btn-add-child" onClick={() => onAddSpouse?.(person)}>
              + 添加配偶
            </button>
            <button className="btn-danger btn-delete" onClick={() => onDelete?.(person.id)}>
              删除此人
            </button>
          </div>
        ) : (
          <div className="readonly-hint">{readonlyText || '🔒 你当前为只读权限，无法编辑族谱'}</div>
        )}
      </div>
    </div>
  )
}
