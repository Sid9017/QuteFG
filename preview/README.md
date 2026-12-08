# QuteFG 角色展馆

展馆的全身预览采用并排取景、深色地面与角色投影。灯位参考 [Gizlet Models Viewer](https://github.com/gizlet/models-viewer/blob/main/src/gpu.rs)。人形参考几何取自 Kay Lousberg 的 [KayKit Adventurers 1.0](https://github.com/KayKit-Game-Assets/KayKit-Character-Pack-Adventures-1.0/tree/672074b73ba276876a19e8816ecdc5241817ab47)，原始资产采用 [CC0 1.0](https://creativecommons.org/publicdomain/zero/1.0/) 授权，具体来源记录在 `src/human-reference.js`。

林克、路飞、皮卡丘、酷霸王的程序化三维模型，以及待机、行走、跳跃、普攻和技能五种动作。角色使用右手坐标系，Y 向上，面朝 +Z，脚下地面位于 Y = 0。模型以带层级的刚性部件拼装，动作烘焙成标准 glTF 节点动画。

在此目录运行 `npm ci`、`npm run build`，用浏览器打开 `dist/index.html`。预览内嵌渲染器和模型，支持本地离线打开。数字 1–4 选择角色，方向键移动，空格跳跃，J 普攻，K 放技能。拖动舞台可以旋转，滚轮缩放，拖动动作进度条可以定格。

`npm run models` 生成 `dist/models/{link,luffy,pikachu,bowser}.glb`，并重新载入检查动画。每个 GLB 包含 `idle`、`walk`、`jump`、`attack` 和 `skill` 片段。前两种可循环播放，其余动作单次播放后回到待机。方向移动由控制器驱动。

## 擂台模拟页

打开 `dist/arena.html` 观看自动对战。半透明 R36S 控件、键盘和标准映射手柄都能接管左侧角色。左右移动，A 轻击，B 重击，X 跳跃，按住 Y 防守，L1 踢腿，R1 绝技。跳起后按 A 快速出脚，按 B 使出较慢、向下压的重踢；每次起跳只能空踢一次。键盘对应方向键、K / J / I / U、Q / E。
