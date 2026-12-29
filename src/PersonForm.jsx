// 人物编辑表单：新增 / 编辑人物
// preset: 预设值（如添加子女时预填父/母与世代）

import { useState } from 'react'
import { EMPTY_PERSON } from './model'

export default function PersonForm({ person, persons, marriages = [], preset, onSave, onCancel }) {
  const [form, setForm] = useState(() => {
    if (person) {
      // 老数据里人物本身没存 fatherId / motherId，父母关系只写在 marriages.children 里。
      // 这里先把真实父母从婚姻里回填到表单，避免用户直接保存时把父母关系“存丢”。
      const parentMarriage = marriages.find((m) => (m.children || []).includes(person.id))
      return {
        ...person,
        fatherId: person.fatherId || parentMarriage?.husbandId || '',
        motherId: person.motherId || parentMarriage?.wifeId || '',
      }
    }
    return { ...EMPTY_PERSON, ...(preset || {}) }
  })

  const update = (key, value) => setForm((f) => ({ ...f, [key]: value }))

  const handleSubmit = (e) => {
    e.preventDefault()
    if (!form.name.trim()) {
      alert('请填写姓名')
      return
    }
    onSave(form)
  }

  // 显示标题：编辑 / 新增 / 添加子女
  const title = person?.id
    ? '编辑人物'
    : preset?.spouseOf
      ? '添加配偶'
      : preset?.fatherId || preset?.motherId
        ? '添加子女'
        : '新增人物'

  return (
    <div className="form-overlay">
      <form className="person-form" onSubmit={handleSubmit}>
        <h2>{title}</h2>

        <label>
          姓名 *
          <input value={form.name} onChange={(e) => update('name', e.target.value)} />
        </label>

        <label>
          性别
          <select value={form.gender} onChange={(e) => update('gender', e.target.value)}>
            <option value="男">男</option>
            <option value="女">女</option>
          </select>
        </label>

        <label>
          世代（第几世）
          <input
            type="number"
            min="1"
            value={form.generation}
            onChange={(e) => update('generation', Number(e.target.value))}
          />
        </label>

        <label>
          出生年份
          <input value={form.birth} onChange={(e) => update('birth', e.target.value)} placeholder="如 1950" />
        </label>

        <label>
          卒年（在世留空）
          <input value={form.death} onChange={(e) => update('death', e.target.value)} placeholder="留空表示在世" />
        </label>

        <label>
          字 / 辈分
          <input value={form.zi} onChange={(e) => update('zi', e.target.value)} />
        </label>

        <label>
          父亲
          <select
            value={form.fatherId}
            onChange={(e) => update('fatherId', e.target.value)}
          >
            <option value="">（无）</option>
            {persons
              .filter((p) => p.gender === '男' && p.id !== form.id)
              .map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
          </select>
        </label>

        <label>
          母亲
          <select
            value={form.motherId}
            onChange={(e) => update('motherId', e.target.value)}
          >
            <option value="">（无）</option>
            {persons
              .filter((p) => p.gender === '女' && p.id !== form.id)
              .map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
          </select>
        </label>

        <label>
          事迹 / 备注
          <textarea rows="3" value={form.note} onChange={(e) => update('note', e.target.value)} />
        </label>

        <div className="form-actions">
          <button type="submit" className="btn-primary">保存</button>
          <button type="button" className="btn-ghost" onClick={onCancel}>取消</button>
        </div>
      </form>
    </div>
  )
}
