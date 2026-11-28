# 第三方依赖声明(Third-Party Notices)

本文件随构建产物一同分发，列出 EasyMode（decaid-skin）运行时 npm 生产依赖闭包的版权声明与许可证全文。

- 本文件仅覆盖**npm 生产依赖闭包**；项目自身代码以 MIT 许可证发布，完整许可文本见本文件同目录的 `LICENSE`（仓库根目录亦提供），本文件不改变项目自身的许可。
- 覆盖范围以 `package-lock.json` 为准的生产依赖闭包(可用 `npm ls --omit=dev --all` 核对),即 React、ReactDOM、i18next / react-i18next、qrcode 及其全部生产传递依赖(含 qrcode 随包分发的 CLI 依赖链 yargs 等,以保证随包分发的完整性)。
- 不包含仅开发期使用的工具链(devDependencies,以及 lockfile 中标记为 `dev` / `devOptional` 的包,如 typescript、vite、vitest、`@types/*` 类型定义),它们不会进入运行时产物。
- 维护方式:升级或增删依赖后,重新执行 `npm ls --omit=dev --all`,并对照各包安装目录(`node_modules/<pkg>`)中的 `LICENSE` 文件更新本清单。

## 依赖清单与版权

### MIT 许可证

以下包均以 MIT 许可证发布(许可证全文见下文「MIT License 全文」):

| 包 | 版本 | 版权声明 |
| --- | --- | --- |
| react | 18.3.1 | Copyright (c) Facebook, Inc. and its affiliates. |
| react-dom | 18.3.1 | Copyright (c) Facebook, Inc. and its affiliates. |
| scheduler | 0.23.2 | Copyright (c) Facebook, Inc. and its affiliates. |
| i18next | 27.1.1 | Copyright (c) 2011-present i18next |
| react-i18next | 18.0.1 | Copyright (c) 2015-present i18next |
| html-parse-stringify | 4.0.1 | Copyright (c) 2025 Henrik Joreteg \<henrik@joreteg.com\>; Copyright (c) 2026-present i18next (https://github.com/i18next) |
| qrcode | 1.5.4 | Copyright (c) 2012 Ryan Day |
| pngjs | 5.0.0 | pngjs2 original work Copyright (c) 2015 Luke Page & Original Contributors; pngjs derived work Copyright (c) 2012 Kuba Niegowski |
| yargs | 15.4.1 | Copyright 2010 James Halliday (mail@substack.net); Modified work Copyright 2014 Contributors (ben@npmjs.com) |
| loose-envify | 1.4.0 | Copyright (c) 2015 Andres Suarez \<zertosh@gmail.com\> |
| js-tokens | 4.0.0 | Copyright (c) 2014, 2015, 2016, 2017, 2018 Simon Lydell |
| color-convert | 2.0.1 | Copyright (c) 2011-2016 Heather Arthur \<fayearthur@gmail.com\> |
| color-name | 1.1.4 | Copyright (c) 2015 Dmitry Ivanov |
| emoji-regex | 8.0.0 | Copyright Mathias Bynens \<https://mathiasbynens.be/\> |
| require-directory | 2.1.1 | Copyright (c) 2011 Troy Goode \<troygoode@gmail.com\> |
| ansi-regex | 5.0.1 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| ansi-styles | 4.3.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| camelcase | 5.3.1 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| decamelize | 1.2.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| find-up | 4.1.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| is-fullwidth-code-point | 3.0.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| locate-path | 5.0.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| p-limit | 2.3.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| p-locate | 4.1.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| p-try | 2.2.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| path-exists | 4.0.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| string-width | 4.2.3 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| strip-ansi | 6.0.1 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |
| wrap-ansi | 6.2.0 | Copyright (c) Sindre Sorhus \<sindresorhus@gmail.com\> (sindresorhus.com) |

### ISC 许可证

以下包均以 ISC 许可证发布(许可证全文见下文「ISC License 全文」):

| 包 | 版本 | 版权声明 |
| --- | --- | --- |
| cliui | 6.0.0 | Copyright (c) 2015, Contributors |
| get-caller-file | 2.0.5 | Copyright 2018 Stefan Penner |
| require-main-filename | 2.0.0 | Copyright (c) 2016, Contributors |
| set-blocking | 2.0.0 | Copyright (c) 2016, Contributors |
| which-module | 2.0.1 | Copyright (c) 2016, Contributors |
| y18n | 4.0.3 | Copyright (c) 2015, Contributors |
| yargs-parser | 18.1.3 | Copyright (c) 2016, Contributors |

### dijkstrajs(MIT,许可证文本为其自带版本)

dijkstrajs@1.0.3 以 MIT 许可证发布,但其 `LICENSE.md` 使用自带措辞,全文如下:

```
Dijkstra path-finding functions. Adapted from the Dijkstar Python project.

Copyright (C) 2008
  Wyatt Baldwin <self@wyattbaldwin.com>
  All rights reserved

Licensed under the MIT license.

  http://www.opensource.org/licenses/mit-license.php

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## MIT License 全文

上述 MIT 许可证依赖的许可证正文一致,全文如下(各包对应的版权声明见上表):

```
MIT License

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## ISC License 全文

上述 ISC 许可证依赖的许可证正文一致,全文如下(各包对应的版权声明见上表):

```
ISC License

Permission to use, copy, modify, and/or distribute this software
for any purpose with or without fee is hereby granted, provided
that the above copyright notice and this permission notice
appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES
OF MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE
LIABLE FOR ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES
OR ANY DAMAGES WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS,
WHETHER IN AN ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION,
ARISING OUT OF OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.
```
