# CUNY IndoorNav — AI-Powered Campus Indoor Navigation

## 项目概述

本项目符合 CUNY AI Innovation Challenge 的 **CUNY Student Community & Digital Access** 主题，旨在帮助新生、访客和行动不便的学生熟悉校园环境。用户输入具体教室编号（例如 F1201），系统根据建筑地图和用户当前位置计算路线，并在简化的 3D 模型中展示导航结果。

核心技术问题：**3D 建模、室内定位和路径规划是三个独立的问题。** 即使拥有完整的教学楼三维模型，软件也不一定知道用户现在在哪里。

## 一、整体系统架构

```mermaid
flowchart TD
    A[建筑逃生平面图] --> C[地图数据处理]
    B[实地拍摄照片] --> C
    C --> D[3D 建筑模型]
    C --> E[Navigation Graph]
    D --> F[室内定位与用户目的地]
    E --> F
    F --> G[A* 最短路径算法]
    G --> H[导航界面]
```

- 建筑逃生平面图：房间、走廊、楼梯、电梯。
- 实地拍摄照片：门牌、路标、建筑特征。
- 地图数据处理：AI 图像识别、人工校验、坐标提取。
- 3D 建筑模型：负责可视化。
- Navigation Graph：负责路径计算。
- 室内定位与用户输入：确定当前位置与目标教室，例如 F1201。
- A*：计算同层及跨楼层路径。
- 导航界面：3D 路线、方向提示、楼层切换、语音引导。

## 二、原始方案的不足与改进

| 原始想法 | 存在的问题 | 改进方案 |
|---|---|---|
| Google Maps API 定位 | 室内 GPS 精度不足，难以区分相邻教室和楼层 | 门牌识别、二维码定位 |
| 3D 建模整个教学楼 | 工作量太大，且建模本身不能解决定位 | 根据平面图自动生成简化模型 |
| 拍摄逃生地图 | 地图可能没有完整门牌、比例尺和无障碍信息 | AI 提取信息后人工校验 |
| AI 判断最短路径 | LLM 可能产生不存在的路线 | 使用 A* 图搜索算法 |
| 用户只输入目的地 | 缺少起点，无法计算路径 | 扫描门牌或手动选择当前位置 |
| 实时导航 | 无法持续获取用户的精确位置 | 在关键路口重新确认位置 |
| 最短路径 | 最短路线不一定适合残障人士 | 增加无障碍路线模式 |

Google Maps SDK 可以展示已有的部分室内地图，但不能保证覆盖 BMCC 的教学楼。Google ARCore Geospatial API 也依赖视觉定位系统的覆盖范围，不能直接解决任意建筑的室内定位问题。

**因此，Google Maps API 不应该成为室内导航系统的核心依赖。**

## 三、如何利用逃生地图生成 3D 模型

1. **采集平面图（Floor Plan Collection）：** 获取各楼层的建筑布局。
2. **提取结构（Structure Extraction）：** 识别墙壁、门、走廊和楼梯。
3. **生成 3D 模型（3D Reconstruction）：** 将二维墙体沿 Z 轴拉伸。
4. **绘制导航路径（Route Visualization）：** 在模型中展示算法计算的路线。

不需要使用 Blender 手动绘制整个教学楼。可以使用 Three.js 根据二维坐标自动生成墙壁、地面和房间。

建议将每一层的数据保存为 JSON，例如：

```json
{
  "building": "F",
  "floor": 12,
  "rooms": [
    {
      "id": "F1201",
      "x": 10,
      "y": 20,
      "width": 8,
      "depth": 6,
      "entrance": "node_01"
    }
  ]
}
```

3D 模型和导航算法共享同一套坐标数据，避免模型与实际导航路线不一致。

## 四、核心导航算法：A*

使用 A*（A-Star Algorithm），而不是让大语言模型直接计算路线。

首先，将整个建筑转换为一个加权图（Weighted Graph）：

- **Node（节点）：** 教室门口、走廊交叉点、楼梯、电梯。
- **Edge（边）：** 两个节点之间实际可以通行的道路。
- **Weight（权重）：** 实际距离或者预计通行时间。

### 算法演示

以下为虚构楼层，用于演示最短路径算法，并非 BMCC 的真实建筑布局。距离单位为米。

```mermaid
graph LR
    S((Start)) ---|10| A((A))
    A ---|11| B((B))
    B ---|11| C((C))
    A ---|6.5| D((D))
    D ---|11| E((E))
    E ---|11| F((F))
    B ---|6.5| E
    F ---|6.5| C
    C ---|6.5| R1[F1201]
    B ---|6.5| R2[F1202]
    A ---|6.5| R3[F1203]
```

| 场景 | 路线 | 距离 |
|---|---|---:|
| 前往 F1201 | S → A → B → C → F1201 | 38.5 m |
| 前往 F1202 | S → A → B → F1202 | 27.5 m |
| 前往 F1203 | S → A → F1203 | 16.5 m |
| B–C 走廊关闭，前往 F1201 | S → A → B → E → F → C → F1201 | 51.5 m |

关闭道路后也存在其他等长最短路径。原交互式演示使用 Dijkstra 计算，与正确配置启发函数的 A* 具有相同的最短路径目标。此处将交互界面转换为静态示意图和结果表。以 1.2 m/s 为假设步行速度，可以估算步行时间。

### A* 数学原理

$$f(n)=g(n)+h(n)$$

- $g(n)$：从起点到当前节点已经走过的距离。
- $h(n)$：当前节点到目的地的预计最短距离。
- $f(n)$：经过该节点到达目的地的估计总代价。

如果采用三维坐标，并且边权重是实际通行距离，可以使用欧几里得距离作为启发函数：

$$h(n)=\sqrt{(x_n-x_t)^2+(y_n-y_t)^2+(z_n-z_t)^2}$$

在图数据准确且启发函数满足相应条件时，A* 可以保证找到最短路径。

### Python 核心算法

```python
import heapq
import math


def astar(graph, coordinates, start, goal,
          accessible=False):

    def heuristic(node):
        return math.dist(
            coordinates[node],
            coordinates[goal]
        )

    queue = [(heuristic(start), 0, start)]
    distances = {start: 0}
    parent = {}

    while queue:
        _, cost, current = heapq.heappop(queue)

        if cost > distances[current]:
            continue

        if current == goal:
            path = [goal]

            while path[-1] != start:
                path.append(parent[path[-1]])

            return {
                "path": path[::-1],
                "distance": cost
            }

        for edge in graph.get(current, []):
            neighbor = edge["to"]

            # 排除关闭的道路
            if edge.get("blocked", False):
                continue

            # 无障碍模式
            if accessible and not edge.get(
                "accessible", False
            ):
                continue

            new_cost = cost + edge["distance"]

            if new_cost < distances.get(
                neighbor, float("inf")
            ):
                distances[neighbor] = new_cost
                parent[neighbor] = current

                priority = new_cost + heuristic(neighbor)

                heapq.heappush(
                    queue,
                    (priority, new_cost, neighbor)
                )

    return None
```

这个算法支持最短路径、道路关闭、重新规划、跨楼层节点以及无障碍道路过滤。前提是图中的距离和通行属性经过正确标注。

## 五、最难解决的问题：Indoor Positioning

| 定位技术 | 实现难度 | 本次比赛是否推荐 |
|---|---|---|
| GPS | 低，但室内不可靠 | 不推荐 |
| 手动选择当前位置 | 低 | 推荐作为备用 |
| AI 门牌识别 | 低至中 | 强烈推荐 |
| QR Code | 低 | 推荐 |
| Wi-Fi Fingerprinting | 高，需要采集信号数据 | 暂不推荐 |
| Bluetooth Beacon | 高，需要部署硬件 | 暂不推荐 |
| Visual SLAM | 很高 | 后续开发 |
| 手机传感器融合 | 高，存在累计漂移 | 后续开发 |

### 推荐方案：Visual Landmark Localization

1. **扫描附近的教室门牌。** 用户打开相机，拍摄附近的门牌，AI 识别出房间编号，例如 F1205。
2. **匹配地图节点。** 系统通过数据库找到 F1205 的位置，作为用户当前位置的近似参考点，并要求用户确认。
3. **生成路线。** 输入 F1201，使用 A* 计算路径，在 3D 模型中显示路线并提供方向指引。

可以使用 Google ML Kit Text Recognition 识别门牌，也可以使用其 Barcode Scanning 功能识别二维码。这些功能不依赖 Google Maps 的室内地图。

需要注意：识别门牌只能确认用户在该房间附近，并不能直接获取用户的精确坐标和面朝方向。

## 六、如何体现 Agentic AI？

单纯的 A* 加上 3D 模型是一个不错的软件工程项目，但 **A* 本身不属于 Agentic AI**。这是参加 AI Software Track 必须考虑的问题。

建议设计一个能够调用导航工具的 AI Agent。

```mermaid
flowchart TD
    A[User Request: Get to F1201 without stairs] --> B[Navigation AI Agent]
    B --> C[Locate User]
    B --> D[Find Room]
    B --> E[Calculate Route]
    B --> F[Validate Route]
    C --> G[Navigation Instructions]
    D --> G
    E --> G
    F --> G
```

| Agent 工具 | 功能 |
|---|---|
| Locate User | 识别门牌与楼层 |
| Find Room | 查询教室数据库 |
| Calculate Route | 调用 A* 算法 |
| Validate Route | 检查道路与无障碍条件 |

AI 负责理解目标、当前位置和特殊需求，决策并调用工具；确定性算法负责计算和验证路径。最终提供 3D 路线、自然语言指引和重新规划功能。这种架构能够减少 AI 幻觉。

## 七、推荐技术栈

| 模块 | 技术 |
|---|---|
| 前端 | React + TypeScript |
| 3D 建模和渲染 | Three.js / React Three Fiber |
| 2D 地图 | SVG |
| 图片识别 | Gemini API 或 Google ML Kit |
| 平面图处理 | OpenCV + 人工校验 |
| 导航算法 | A* / Python |
| 后端 | FastAPI |
| 地图数据库 | JSON / SQLite |
| Agentic AI | LLM Function Calling |
| 语音导航 | Text-to-Speech |

## 八、两天 Hackathon 的开发优先级

| 阶段 | 任务 | 估计工作量 | 内容 |
|---|---|---:|---|
| Phase 1 | 地图数字化 | 2 小时 | 拍摄两个楼层平面图，确认教室编号、走廊和通行节点。 |
| Phase 2 | 实现导航算法 | 2 小时 | 构建加权图，实现 A*、跨楼层导航与道路过滤。 |
| Phase 3 | 3D 可视化 | 3 小时 | 通过 Three.js 生成简化建筑模型，绘制导航路径。 |
| Phase 4 | AI Agent 及定位 | 3 小时 | 实现门牌识别、自然语言输入和导航工具调用。 |
| Phase 5 | 实际测试及展示 | 2 小时 | 实地验证路线，测试错误门牌、错误楼层和无障碍模式。 |

以上是估计的开发工作量，不是实际完成时间，团队成员可以并行开发。

## 九、最终建议

核心创新定义为：

> **AI-Powered Indoor Navigation Using Floor Plan Reconstruction, Visual Landmark Localization, and A* Pathfinding.**

即结合平面图重建、视觉地标定位和最短路径算法的 AI 室内导航系统。

该项目与 Buddy Walk 研究存在技术上的延续性：视觉匹配、位置验证、置信度判断和错误处理，都可以运用到新的室内导航场景中。

本次比赛不要尝试覆盖整栋教学楼。先实现两个楼层、10–20 个教室，做出一个完整可运行的系统。目前尚未获得实际逃生平面图，因此还无法构建真实的 F1201 导航数据，也不能验证实际距离、楼梯连接及无障碍路线。

**一个真正能够带评委找到教室的原型，比一个精美但无法准确导航的完整 3D 教学楼更有竞争力。**

---

文档转换说明：本文根据前述项目方案整理为 Markdown。原有交互组件和图片展示转换为 Mermaid 流程图、静态示例及文字说明；原回复中的在线引用未在本次转换中重新核验，因此不保留不可访问的引用标识。
