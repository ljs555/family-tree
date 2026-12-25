// 人物详情面板：显示选中人物的完整信息
// canEdit 为 true 时显示编辑/删除/添加子女按钮，否则只读

export default function PersonDetail({ person, canEdit, onClose, onEdit, onDelete, onAddChild }) {
  if (!person) return null

  const years = [person.birth, person.death].filter(Boolean).join(' - ')
  const alive = !person.death

  return (
    <div className="detail-panel">
      <div className="detail-header">
        <h2>{person.name}</h2>
        <button className="btn-close" onClick={onClose}>✕</button>
      </div>

      <div className="detail-body">
        <div className="detail-row">
          <span className="label">性别</span>
          <span className="value">{person.gender}</span>
        </div>
        <div className="detail-row">
          <span className="label">世代</span>
          <span className="value">第 {person.generation} 世</span>
        </div>
        {person.zi && (
          <div className="detail-row">
            <span className="label">字/辈分</span>
            <span className="value">{person.zi}</span>
          </div>
        )}
        <div className="detail-row">
          <span className="label">生卒</span>
          <span className="value">
            {years || '未知'} {alive ? '（在世）' : ''}
          </span>
        </div>
        {person.note && (
          <div className="detail-row">
            <span className="label">事迹</span>
            <span className="value">{person.note}</span>
          </div>
        )}
      </div>

      {canEdit ? (
        <>
          <button className="btn-edit" onClick={() => onEdit?.(person)}>
            编辑此人
          </button>
          <button className="btn-add-child" onClick={() => onAddChild?.(person)}>
            + 添加子女
          </button>
          <button className="btn-danger btn-delete" onClick={() => onDelete?.(person.id)}>
            删除此人
          </button>
        </>
      ) : (
        <div className="readonly-hint">
          🔒 你当前为只读权限，无法编辑族谱
        </div>
      )}
    </div>
  )
}

