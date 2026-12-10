# 缝制工序单 — Teddy bear v7 - every piece named, no shared pairings

## 0. 裁片

| 片 | 数量 | 缝法 |
|---|---|---|
| GORE | 8 | 机缝 |
| EAR | 4 | 手缝（翻面后） |
| BODY_A | 1 | 机缝 |
| GUSSET_A | 1 | 机缝 |
| LEG_A | 1 | 机缝 |
| LEG_PAD_A | 1 | 机缝 |
| ARM_A | 1 | 机缝 |
| ARM_CAP_A | 1 | 机缝 |
| BODY_B | 1 | 机缝 |
| GUSSET_B | 1 | 机缝 |
| LEG_B | 1 | 机缝 |
| LEG_PAD_B | 1 | 机缝 |
| ARM_B | 1 | 机缝 |
| ARM_CAP_B | 1 | 机缝 |

**全部裁片必须同向裁剪（顺毛一致）**，否则成品会出现颜色分块。

## 1. 描线与标记

- 橙色缝线描到布**反面**；
- 蓝色 **+** 是对位点，布边剪 2–3 mm 小口；
- 黑色箭头是顺毛方向，橙色虚线是拉伸方向。

## 2. 缝合顺序（由缝线图推导）

 1. **GORE#1**  +  **GORE#2**   —  GORE.left  <->  GORE.right
 2. **GORE#3**  +  **GORE#4**   —  GORE.left  <->  GORE.right
 3. **GORE#5**  +  **GORE#6**   —  GORE.left  <->  GORE.right
 4. **GORE#7**  +  **GORE#8**   —  GORE.left  <->  GORE.right
 5. **EAR#1**  +  **EAR#2**   —  EAR.rim  <->  EAR.rim
 6. **EAR#3**  +  **EAR#4**   —  EAR.rim  <->  EAR.rim
 7. **BODY_A#1**  +  **GUSSET_A#1**   —  BODY_A.outer_a  <->  GUSSET_A.long
 8. **BODY_B#1**  +  **GUSSET_B#1**   —  BODY_B.outer_b  <->  GUSSET_B.long
 9. **GORE#1+GORE#2**  +  **GORE#3+GORE#4**   —  GORE.left  <->  GORE.right
10. **GORE#5+GORE#6**  +  **GORE#7+GORE#8**   —  GORE.left  <->  GORE.right
11. **EAR#1+EAR#2**  +  **EAR#3+EAR#4**   —  EAR.rim  <->  EAR.rim
12. **BODY_A#1+GUSSET_A#1**  +  **BODY_B#1+GUSSET_B#1**   —  GUSSET_A.end_join  <->  GUSSET_B.end_join
13. **GORE#1+GORE#2+GORE#3+GORE#4**  +  **GORE#5+GORE#6+GORE#7+GORE#8**   —  GORE.left  <->  GORE.right
14. **LEG_A#1**  +  **LEG_PAD_A#1**   —  LEG_A.big_rim  <->  LEG_PAD_A.rim
15. **ARM_A#1**  +  **ARM_CAP_A#1**   —  ARM_A.small_rim  <->  ARM_CAP_A.rim
16. **LEG_B#1**  +  **LEG_PAD_B#1**   —  LEG_B.big_rim  <->  LEG_PAD_B.rim
17. **ARM_B#1**  +  **ARM_CAP_B#1**   —  ARM_B.small_rim  <->  ARM_CAP_B.rim
18. **LEG_A#1+LEG_PAD_A#1**  +  **BODY_A#1+BODY_B#1+GUSSET_A#1+GUSSET_B#1**   —  LEG_A.small_rim  <->  BODY_A.leg_hole
19. **ARM_A#1+ARM_CAP_A#1**  +  **BODY_A#1+BODY_B#1+GUSSET_A#1+GUSSET_B#1+LEG_A#1+LEG_PAD_A#1**   —  ARM_A.big_rim  <->  BODY_A.arm_hole
20. **LEG_B#1+LEG_PAD_B#1**  +  **ARM_A#1+ARM_CAP_A#1+BODY_A#1+BODY_B#1+GUSSET_A#1+GUSSET_B#1+LEG_A#1+LEG_PAD_A#1**   —  LEG_B.small_rim  <->  BODY_B.leg_hole
21. **ARM_B#1+ARM_CAP_B#1**  +  **ARM_A#1+ARM_CAP_A#1+BODY_A#1+BODY_B#1+GUSSET_A#1+GUSSET_B#1+LEG_A#1+LEG_B#1+LEG_PAD_A#1+LEG_PAD_B#1**   —  ARM_B.big_rim  <->  BODY_B.arm_hole

## 3. 环缝（整圈对整圈）

- **neck**： A = BODY_A.top x1 + BODY_B.top x1 + GUSSET_A.end_neck x1 + GUSSET_B.end_neck x1 ； B = GORE.neck x8
    - body neck rim against the head's neck rim

环缝前先**四等分打对位点**，整圈均分，否则会拧。

## 3b. 工艺约束

- **返口**：GUSSET_A 的 long 边留 70 mm 不缝，翻面从这里出去。
- 上面所有机缝都在**翻面之前**完成；翻面、填棉、封返口在这之后。
- 先少填棉再补，一次塞满会出硬块。

## 3c. 没有接上的部件

- **GORE#1 + GORE#2 + GORE#3 + GORE#4 + GORE#5 + GORE#6 + GORE#7 + GORE#8** — 缝线图里没有连到主体，必须人工决定怎么装（通常是翻面后手缝）。
- **EAR#1 + EAR#2 + EAR#3 + EAR#4** — 缝线图里没有连到主体，必须人工决定怎么装（通常是翻面后手缝）。
- **ARM_A#1 + ARM_B#1 + ARM_CAP_A#1 + ARM_CAP_B#1 + BODY_A#1 + BODY_B#1 + GUSSET_A#1 + GUSSET_B#1 + LEG_A#1 + LEG_B#1 + LEG_PAD_A#1 + LEG_PAD_B#1** — 缝线图里没有连到主体，必须人工决定怎么装（通常是翻面后手缝）。

## 4. 未定义的部分

- **四肢与身体的连接方式尚未定义**：模板里没有四肢在身体上的开口，工序到此为止。
- 翻面、填棉、封口不在缝线图里，需人工判断。
- 耳朵、端盖建议最后手缝，机器缝容易歪。

---

本单由 engine/assembly.py 从模板的缝线图推导，不是手写清单。