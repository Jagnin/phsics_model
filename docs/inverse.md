# 匀变速直线运动反求

适用于沿水平方向运动的一个物体。向右取正，位移、初速度、末速度和加速度都保留符号。输入 `finalSpeed` 或 `displacement` 即使用反求器。省略未知字段，数值 0 表示已知量为零。

```json
{
  "domain": "dynamics",
  "title": "制动距离",
  "question": "小车以 −2 m/s² 的加速度直线制动，前进 16 m 时恰好停止。求初速度和制动时间。",
  "bodies": [{"id":"A","kind":"rail","angle":0,"acceleration":-2}],
  "displacement": 16,
  "finalSpeed": 0
}
```

由 $s=vt-at^2/2$ 得 $16=t^2$，时间为 4 s。再由 $u=v-at$ 得初速度为 8 m/s。正向计算的末速度应为零，位移应为 16 m。

- 必须至少给出五项中的三项。物体上的 `speed` 表示初速度 u（m/s），`acceleration` 表示加速度 a（m/s²）。场景上的 `duration`、`finalSpeed`、`displacement` 分别表示时间 t（s）、末速度 v（m/s）、有向位移 s（m）。
- 时间未知时，先消元求正时间，拒绝无正根、两个不同正根或解不唯一的条件。例如初速度 2 m/s，加速度 −2 m/s²，位移 0.75 m 可对应 0.5 s 和 1.5 s，需补充末速度或时间。
- 时间确定后将条件化为关于 u 与 at 的线性方程，取两个独立方程求解，核对其他已知量。再用[动力学求解器](dynamics.md)生成完整轨迹，回代核对末速度和位移。
- 不可同时设置外力、摩擦、落地、连接、场或多物体。`displacement` 表示位移，发生折返时不可直接填路程。

[反求测试](../tests/inverse.test.ts)覆盖含末态的九种三量组合、退化情形、多个时间解和矛盾条件。运行 `node --import tsx --test tests/inverse.test.ts`，本次 22 项通过，0 项失败。
