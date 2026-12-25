// 族谱数据模型：人物 + 婚姻关系（对齐 GEDCOM 的核心概念）

// 人物节点
// {
//   id: 唯一标识
//   name: 姓名
//   gender: '男' | '女'
//   birth: 出生年份（字符串，可含"约"、朝代等）
//   death: 卒年（空表示在世）
//   fatherId: 父亲 id（可空）
//   motherId: 母亲 id（可空）
//   generation: 世代序号（第几世）
//   zi: 字 / 辈分字
//   note: 事迹/备注
//   photo: 照片 URL（可空）
//   isAdmin: 是否管理员（true 表示拥有编辑权限，可指定/取消他人）
// }

// 婚姻关系
// {
//   id: 唯一标识
//   husbandId: 夫 id
//   wifeId: 妻 id
//   children: 子女 id 数组
// }

// 完整数据对象
// {
//   persons: Person[],
//   marriages: Marriage[],
//   rootId: 起始展示的祖先 id（可空，默认找最顶层）
// }

export const EMPTY_PERSON = {
  id: '',
  name: '',
  gender: '男',
  birth: '',
  death: '',
  fatherId: '',
  motherId: '',
  generation: 1,
  zi: '',
  note: '',
  photo: '',
  isAdmin: false,
}
