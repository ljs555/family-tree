// 内置示例数据：一个四代同堂的示例家族（张三家族）

export const sampleData = {
  rootId: 'p1',
  persons: [
    // 第一代
    { id: 'p1', name: '张德厚', gender: '男', birth: '1900', death: '1980', generation: 1, zi: '字承先', note: '始迁祖，由山西迁至本地' },
    { id: 'p2', name: '李氏', gender: '女', birth: '1903', death: '1985', generation: 1, zi: '', note: '' },

    // 第二代（张德厚夫妇的子女）
    { id: 'p3', name: '张守仁', gender: '男', birth: '1925', death: '2008', generation: 2, zi: '', note: '长子' },
    { id: 'p4', name: '张守义', gender: '男', birth: '1928', death: '2015', generation: 2, zi: '', note: '次子' },
    { id: 'p5', name: '张秀英', gender: '女', birth: '1931', death: '2019', generation: 2, zi: '', note: '长女，嫁入王家' },

    // 第二代配偶
    { id: 'p6', name: '王氏', gender: '女', birth: '1927', death: '2010', generation: 2, zi: '', note: '张守仁之妻' },
    { id: 'p7', name: '赵氏', gender: '女', birth: '1930', death: '2018', generation: 2, zi: '', note: '张守义之妻' },

    // 第三代
    { id: 'p8', name: '张建中', gender: '男', birth: '1950', death: '', generation: 3, zi: '', note: '张守仁长子' },
    { id: 'p9', name: '张建国', gender: '男', birth: '1953', death: '', generation: 3, zi: '', note: '张守仁次子' },
    { id: 'p10', name: '张建明', gender: '男', birth: '1956', death: '2021', generation: 3, zi: '', note: '张守义之子' },
    { id: 'p11', name: '张丽华', gender: '女', birth: '1958', death: '', generation: 3, zi: '', note: '张守义之女' },

    // 第三代配偶
    { id: 'p12', name: '刘氏', gender: '女', birth: '1952', death: '', generation: 3, zi: '', note: '张建中之妻' },
    { id: 'p13', name: '陈氏', gender: '女', birth: '1955', death: '', generation: 3, zi: '', note: '张建国之妻' },

    // 第四代
    { id: 'p14', name: '张伟', gender: '男', birth: '1975', death: '', generation: 4, zi: '', note: '张建中长子' },
    { id: 'p15', name: '张强', gender: '男', birth: '1978', death: '', generation: 4, zi: '', note: '张建中次子' },
    { id: 'p16', name: '张敏', gender: '女', birth: '1980', death: '', generation: 4, zi: '', note: '张建国之女' },
    { id: 'p17', name: '张军', gender: '男', birth: '1983', death: '', generation: 4, zi: '', note: '张建国之子' },
  ],
  marriages: [
    { id: 'm1', husbandId: 'p1', wifeId: 'p2', children: ['p3', 'p4', 'p5'] },
    { id: 'm2', husbandId: 'p3', wifeId: 'p6', children: ['p8', 'p9'] },
    { id: 'm3', husbandId: 'p4', wifeId: 'p7', children: ['p10', 'p11'] },
    { id: 'm4', husbandId: 'p8', wifeId: 'p12', children: ['p14', 'p15'] },
    { id: 'm5', husbandId: 'p9', wifeId: 'p13', children: ['p16', 'p17'] },
  ],
}
