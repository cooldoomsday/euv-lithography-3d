# EUV 光刻与芯片制造流程

在浏览器里操作一条 3D 芯片制造产线。切换七个工段，观察机台、微观剖面和晶圆良率图怎样随模拟参数一起变化。

![晶圆曝光机、微观剖面与良率图](docs/preview.jpg)

## 运行

1. [下载当前版本 ZIP](https://github.com/cooldoomsday/euv-lithography-3d/archive/refs/heads/main.zip) 并完整解压，或使用 Git 克隆仓库。
2. 保留文件夹结构，用支持 WebGL 的桌面浏览器打开 `index.html`。无需安装依赖或联网。
3. 点击顶部的「抖音自动演示」观看流程，或从底部工段栏选择一台设备。

```sh
git clone https://github.com/cooldoomsday/euv-lithography-3d.git
```

## 试一次过曝

选择「晶圆曝光」，点击右侧「极限过曝测试」。留意微观剖面中的图形变化，再对照晶圆良率图。点击「重置」回到初始状态。

页面中的机台、工艺参数和良率关系用于科普演示。数值来自程序内的简化模型，不能作为实际生产数据。

| 操作 | 方法 |
| --- | --- |
| 环视、缩放、平移 | 左键拖动、滚动滚轮、右键拖动 |
| 选择工段 | 点击场景中的标签或底部导航 |
| 查看工艺参数 | 切换工段后，在知识面板里拖动滑块 |
| 切换画幅 | 顶部选择 16:9、4:3 或 9:16 |
| 恢复初始状态 | 点击底部「重置」 |

## 源码与版本

- [index.html](index.html) 定义场景容器、知识面板和控件。
- [app.js](app.js) 负责三维场景、动画、交互和指标计算。
- [style.css](style.css) 控制横竖屏布局与界面样式。
- [vendor/three.min.js](vendor/three.min.js) 为本地打包的 Three.js r147，附有 [Three.js 的 MIT 许可证](vendor/THREE-LICENSE.txt)。

默认分支使用 [V2 重制版](https://github.com/cooldoomsday/euv-lithography-3d/tree/v2)。[V1 初版](https://github.com/cooldoomsday/euv-lithography-3d/tree/v1) 可用于比较两次实现。仓库只包含交互模拟相关文件，不含录屏和配乐。
