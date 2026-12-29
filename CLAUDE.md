# CLAUDE.md

このファイルは、このリポジトリで Claude Code が作業する際の方針・制約・アーキテクチャをまとめたものです。実装や変更を行う前に必ず読んでください。

## プロジェクトの目的

そこそこ高速な Markdown 処理パイプラインを構築する。CommonMark 完全準拠を最優先し、Markdown → MDAST → HAST → HTML / プレーンテキスト という4段階の変換を、それぞれ独立した関数として提供する。

## 方針

daifuku は「satteri の Rust コア」と「unified の JS 資産」をつなぐ薄い WASM 層である。

- satteri との違いは2点に絞る。WASM が唯一の実装で WASI / NAPI に依存しないことと、既存の remark / rehype プラグインがそのまま動くこと。
- JS 側のツリーは、形も位置情報も remark と一致させる。基準は satteri ではなく remark の実際の出力とする。
- JS で済む処理は unified の既存パッケージに任せ、自作しない。
- satteri のクレートは定期的に最新へ更新する。バッファ形式が変わったら `js/arena-reader.ts` も合わせる。速い経路が増えていないかも確認する。

次のものは作らない。

- 独自のプラグイン API と独自の構文拡張
- シンタックスハイライト(Shiki などの rehype プラグインを使う)
- MDX のコンパイル(satteri を使う)
- satteri のネイティブ版との速度競争

## 絶対制約

- **NAPI 禁止**: `node-gyp`、`.node` ネイティブアドオン、`napi-rs` 等は一切使用しない。`satteri-napi-binding` クレートは参照・依存しない。
- 生成物は標準の `WebAssembly.instantiate` / wasm-bindgen グルーコードのみで Node.js からロードできる状態を保つこと。対象ランタイムは Node.js のみとする。新しい依存を追加する際は、この制約を壊さないか都度確認する。

## 採用技術・クレート

| 段階 | クレート / 関数 |
|---|---|
| Markdown → MDAST | `satteri-pulldown-cmark` の `parse(source, options) -> (Arena<Mdast>, RefDefs)` |
| MDAST → HAST | `satteri-ast::convert::mdast_arena_to_hast_arena(&Arena<Mdast>) -> Arena<Hast>` |
| HAST → HTML | `satteri-ast::hast::hast_arena_to_html(&Arena<Hast>) -> String` |
| Markdown → HTML | `arena_build::parse_no_positions` と `satteri-ast::mdast_to_html` |
| HAST → Text | `satteri-ast::hast::text_content(&Arena<Hast>, node_id: u32) -> String` |

- CommonMark 準拠度が最優先事項。速度のために準拠度を落とす変更は行わない。
- 迷ったら自作パーサーを書くのではなく、上記クレートの機能で解決できないか先に検討する。
- JS 境界との受け渡しは、まず JSON シリアライズ(`serde_json`)で実装し、動作確認後にボトルネックが判明した場合のみバイナリバッファ形式への切り替えを検討する(いきなり最適化しない)。

## ビルド

```bash
npm run build:wasm      # wasm-pack build -t nodejs → wasm/
npm run build:js        # tsc → dist/
npm run typecheck
npm test
```

- `wasm/` は CommonJS で出力される。ルートの `package.json` は `"type": "module"` なので、`wasm/package.json` を npm パッケージに必ず含める。
- テストとベンチマークは TypeScript を Node.js で直接実行する。`using` 宣言を使うため Node.js 24 以上が必要。

- ターゲットは常に `wasm32-unknown-unknown` であることを確認する(`wasm-pack build` の出力ログで確認可能)。
- `Cargo.toml` に WASI 系 crate(`wasi`, `wasmer*` 等)や NAPI 系 crate(`napi`, `napi-derive`, `node-bindgen` 等)を追加しないこと。CI やレビューでこれらが依存グラフに紛れ込んでいないか確認する。

## 未検証・要確認事項(実装時に必ず確認すること)

以下は docs.rs のドキュメントカバレッジが低く、ソースコードでの確認が取れていない事項。実装時に必ずソース(`cargo doc --open` または GitHub 上の `crates/satteri-ast/src`)を見て裏取りすること。憶測のまま進めない。

1. `Arena<Mdast>` / `Arena<Hast>` が実際に `Serialize` / `Deserialize` を derive しているか。
2. `text_content` に渡す `node_id` の取得方法(ルートノードの ID を確実に取得する API があるか。`Arena` 構築直後の戻り値を保持する設計にする必要があるかもしれない)。
3. `satteri-pulldown-cmark` と `satteri-ast` の対応バージョン範囲(`Cargo.toml` のバージョン指定はビルド時に最新の組み合わせを確認して調整すること)。

## コーディング方針

- Rust 側は `wasm-bindgen` の関数シグネチャで `Result<String, JsValue>` を返し、パース/デシリアライズ失敗時は握りつぶさず JS 側にエラーメッセージを伝える。
- 4つの変換関数(`markdown_to_mdast` / `mdast_to_hast` / `hast_to_html` / `hast_to_text`)は独立して呼び出せる状態を維持する。内部で勝手にパイプライン全体を1関数にまとめない(用途によって途中段階だけ使いたいケースがあるため)。
- 例外は `markdown_to_html` だけとする。位置情報の計算と HAST の作成を省けるため、段階ごとの呼び出しより速い。出力は段階ごとの変換と一致させ、`tests/commonmark_test.ts` で検証する。
- 新しい Markdown 拡張機能(テーブル、脚注等)を有効化する際は `Options` の変更のみで対応し、パーサー自体には手を入れない。
- テストは CommonMark spec test スイートを基準に追加・確認する。`tests/commonmark_test.ts` は Rust 経路と JS 経路の両方で全652例を検証する。
