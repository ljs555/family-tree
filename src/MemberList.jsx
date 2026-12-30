// 列表视图：按世代分组展示全部成员，点击任一卡片等于点击树上的节点
// 用于「树形视图 / 列表视图」切换，人多的族谱用列表找人更快
export default function MemberList({ persons = [], onSelect, onChangeView }) {
  if (!persons.length) return null

  // 按世代分组（第 1 世在最上面）
  const generations = [...new Set(persons.map((p) => p.generation || 1))].sort((a, b) => a - b)

  return (
    <div className="member-wrap">
      {/* 与树形视图同一个切换器，方便在两种视图之间来回跳 */}
      <div className="canvas-topbar member-topbar">
        <div className="canvas-views">
          <button className="view-btn" onClick={() => onChangeView?.('tree')}>
            树形视图
          </button>
          <button className="view-btn active" onClick={() => onChangeView?.('list')}>
            列表视图
          </button>
        </div>
      </div>

      <div className="member-list">
      {generations.map((gen) => {
        const list = persons.filter((p) => (p.generation || 1) === gen)
        return (
          <section className="member-group" key={gen}>
            <div className="member-group-title">
              第 {gen} 世<span className="member-group-count">{list.length} 人</span>
            </div>
            <div className="member-grid">
              {list.map((p) => {
                const years = [p.birth, p.death].filter(Boolean).join(' - ')
                return (
                  <button
                    type="button"
                    key={p.id}
                    className={`member-card ${p.gender === '女' ? 'is-female' : 'is-male'}`}
                    onClick={() => onSelect?.(p.id)}
                  >
                    <span className="member-avatar">{p.name.slice(0, 1)}</span>
                    <span className="member-info">
                      <span className="member-name">{p.name}</span>
                      <span className="member-meta">{years || (p.death ? '' : '在世') || '生卒不详'}</span>
                    </span>
                  </button>
                )
              })}
            </div>
          </section>
        )
      })}
      </div>
    </div>
  )
}
