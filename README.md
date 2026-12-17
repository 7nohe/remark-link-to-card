# remark-link-to-card
[remark](https://github.com/remarkjs/remark) plugin to convert text links to link cards.


## Usage

```bash
npm i remark-link-to-card
```

```js
import { unified } from "unified";
import remarkHtml from "remark-html";
import remarkParse from "remark-parse";
import remarkLinkToCard from 'remark-link-to-card'

const content = `
# Links

[GitHub](https://github.com/)

https://remark.js.org/

`

const parsedContent = await unified()
  .use(remarkParse)
  .use(remarkLinkToCard)
  .use(remarkHtml, { sanitize: false })
  .process(content);

console.log(parsedContent)

```

For the options available, please refer to [the jsdoc](./src/index.ts).

## Functionality

This plugin transforms the following markdown:

```markdown
https://remark.js.org/
```

to the following HTML:

```html
<a class="markdown-link-card-link" href="https://remark.js.org/">
  <div class="markdown-link-card-main">
    <div class="markdown-link-card-title">remark</div>
    <div class="markdown-link-card-description">
      Markdown processor powered by plugins
    </div>
    <div class="markdown-link-card-meta">
      <img class="markdown-link-card-favicon" src="https://www.google.com/s2/favicons?domain=remark.js.org" alt="remark.js.org favicon image" width="14" height="14">
      remark.js.org
    </div>
  </div>
  
  <div class="markdown-link-card-thumbnail">
    <img src="https://raw.githubusercontent.com/remarkjs/remark/website/screenshot.png" alt="remark" class="markdown-link-card-thumbnail-image">
  </div>
</a>
```

### Options

| Option | Type | Default | Description |
| --- | --- | --- | --- |
| `timeout` | `number` | `5000` | Timeout for the request in milliseconds. |
| `classPrefix` | `string` | `'markdown-link-card'` | Prefix for the generated class names. |
| `fetcher` | `LinkCardFetcher` | requests the URL, accepting only `text/html` | Retrieves the HTML a link's Open Graph tags are read from. |
| `checkImage` | `boolean \| LinkCardImageChecker` | `false` | Leaves the thumbnail out when the image could not be displayed. |

#### `fetcher`

By default the plugin requests each link directly. Supply a `fetcher` where a
direct cross-origin request is not possible — running in a browser, where the
request has to go through your own proxy — or to cache, mock, or rate-limit the
lookups.

```ts
import RemarkLinkToCard, { type LinkCardFetcher } from 'remark-link-to-card'

// In a browser, route the request through your own endpoint so it is
// same-origin and not blocked by CORS.
const fetcher: LinkCardFetcher = async (url, { timeout }) => {
  const response = await fetch(`/api/og?url=${encodeURIComponent(url)}`, {
    signal: AbortSignal.timeout(timeout),
  })

  if (!response.ok) {
    throw new Error(`Failed to fetch ${url}: ${response.status}`)
  }

  return response.text()
}

unified().use(RemarkLinkToCard, { fetcher })
```

Throw to signal that the metadata could not be retrieved; the error is logged
and the card falls back to the link text.

#### `checkImage`

Some sites serve their `og:image` with `Cross-Origin-Resource-Policy:
same-origin`, which makes browsers refuse to show it anywhere else, and the card
ends up with a broken thumbnail. Set `checkImage` to leave the thumbnail out of
those cards:

```ts
unified().use(RemarkLinkToCard, { checkImage: true })
```

Each `og:image` is requested once, and dropped if

- the request fails or times out,
- the response is text rather than an image, or
- its `Cross-Origin-Resource-Policy` is `same-origin` or `same-site`.

The title and description are kept either way. It is off by default because it
costs a request per card, to a URL chosen by the linked page. It is meant for
builds and servers: in a browser those responses cannot be read, so supply a
function there instead.

```ts
import RemarkLinkToCard, { type LinkCardImageChecker } from 'remark-link-to-card'

const checkImage: LinkCardImageChecker = async (imageUrl, { pageUrl }) =>
  new URL(imageUrl, pageUrl).hostname !== 'images.example.com'

unified().use(RemarkLinkToCard, { checkImage })
```

Resolve to `false` to leave the thumbnail out. Throwing does the same and logs
the error.

### Styling

You can write your custom styles for your cards.

We also provide some CSS extracted from [Zenn](https://zenn.dev/)'s styles for you to use.

```js
import 'remark-link-to-card/styles/link-card-base.css'
```

Refer to the [source code](./styles) for more details.


## License

MIT
