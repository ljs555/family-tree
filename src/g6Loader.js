// G6（画布引擎）体积很大（压缩后仍有 1MB 左右），而登录页、列表页其实都用不到，
// 所以不在模块顶层静态引入，改成真正要画族谱树时才 import() —— 首屏只下 App 自己的代码，
// 进到族谱画布时再按需下载 G6 那一块，手机弱网下登录会快很多。
let g6Promise = null

// 自定义"固定坐标"布局：直接把节点数据里已有的 style.x / style.y 原样返回。
// 坐标已在 buildGraphData 里算好（夫妻同层并排），这里只负责注册给 G6。
function createFixedLayout(BaseLayout) {
  return class FixedLayout extends BaseLayout {
    id = 'fixed-layout'

    async execute(data) {
      const { nodes = [] } = data
      return {
        nodes: nodes.map((node) => ({
          id: node.id,
          style: {
            x: node.style?.x ?? 0,
            y: node.style?.y ?? 0,
          },
        })),
        edges: (data.edges || []).map((e) => ({
          id: e.id,
          source: e.source,
          target: e.target,
        })),
      }
    }
  }
}

// 返回 Graph 构造函数（同一个页面里只会真正加载一次，之后复用同一个 Promise）
export function loadGraph() {
  if (!g6Promise) {
    g6Promise = import('@antv/g6').then(({ Graph, register, ExtensionCategory, BaseLayout }) => {
      register(ExtensionCategory.LAYOUT, 'fixed-layout', createFixedLayout(BaseLayout))
      return Graph
    })
    // 加载失败（例如网络断了）时清掉缓存，下次进画布还能重试
    g6Promise.catch(() => {
      g6Promise = null
    })
  }
  return g6Promise
}
