import { consola } from "consola";
import he from "he";
import type { PhrasingContent, Root, Text } from "mdast";
import { ofetch } from "ofetch";
import { parseURL } from "ufo";
import type { Plugin } from "unified";
import { visit } from "unist-util-visit";
import { defaultImageChecker, type LinkCardImageChecker } from "./image";
import { readOpenGraph } from "./open-graph";

export type { LinkCardImageChecker } from "./image";

const LOG_PREFIX = "[remark-link-to-card]";

/**
 * Fetches the HTML that a link's Open Graph tags are read from.
 *
 * Throw to signal that the metadata could not be retrieved; the error is
 * logged and the card falls back to the link text.
 */
export type LinkCardFetcher = (
	url: string,
	context: { timeout: number },
) => Promise<string | undefined>;

const defaultFetcher: LinkCardFetcher = async (url, { timeout }) => {
	const raw = await ofetch.raw<string>(url, {
		timeout,
	});
	const contentType = raw.headers.get("content-type");

	// Only process HTML content
	if (contentType?.indexOf("text/html") === -1) {
		throw new Error("Content type is not HTML");
	}

	return raw._data;
};

type RemarkLinkToCardOptions = {
	/**
	 * Timeout for the fetch request in milliseconds.
	 *
	 * @default 5000
	 */
	timeout?: number;
	/**
	 * Prefix for the class names.
	 *
	 * @default 'markdown-link-card'
	 */
	classPrefix?: string;
	/**
	 * Retrieves the HTML for a link instead of requesting it directly.
	 *
	 * Supply this where a direct cross-origin request is not possible — running
	 * in a browser, where the request has to go through your own proxy — or to
	 * cache, mock, or rate-limit the lookups.
	 *
	 * @default a fetcher that requests the URL and accepts only `text/html`
	 */
	fetcher?: LinkCardFetcher;
	/**
	 * Leaves the thumbnail out when the image could not be displayed, instead of
	 * emitting a broken one.
	 *
	 * `true` requests each `og:image` and drops it if the request fails, if it is
	 * not an image, or if its `Cross-Origin-Resource-Policy` keeps other sites
	 * from embedding it. Supply a function to decide for yourself.
	 *
	 * Off by default because it costs a request per card, to a URL the linked
	 * page chose, and because `true` does not work in a browser, where those
	 * responses cannot be read.
	 *
	 * @default false
	 */
	checkImage?: boolean | LinkCardImageChecker;
};

const isValidURL = (text: string): boolean => {
	try {
		const url = new URL(text);
		return url.protocol === "http:" || url.protocol === "https:";
	} catch (_error) {
		return false;
	}
};

const RemarkLinkToCard: Plugin<RemarkLinkToCardOptions[], Root> = (
	options = {},
) => {
	const {
		classPrefix = "markdown-link-card",
		timeout = 5000,
		fetcher = defaultFetcher,
		checkImage = false,
	} = options;

	const imageChecker = checkImage === true ? defaultImageChecker : checkImage;

	// The prefix reaches the raw HTML below, so it is escaped once here. On
	// `hProperties` it is left alone — hast escapes that at serialization.
	const encodedClassPrefix = he.encode(classPrefix);

	return async (tree) => {
		const promises: (() => Promise<void>)[] = [];
		visit(tree, "paragraph", (node, _, parent) => {
			// Check if the parent is a root node
			if (parent?.type !== "root") {
				return;
			}

			// Check if the paragraph has only one child
			if (node.children.length !== 1) {
				return;
			}

			const linkOrTextNode = node.children?.at(0);

			// Check if the child is a link or text node
			if (linkOrTextNode?.type !== "link" && linkOrTextNode?.type !== "text") {
				return;
			}

			let isValid = false;
			let textNode: Text | PhrasingContent | undefined;
			let url: string | undefined;

			switch (linkOrTextNode.type) {
				case "link":
					textNode = linkOrTextNode.children?.at(0);
					isValid = isValidURL(linkOrTextNode.url);
					url = linkOrTextNode.url;
					break;
				case "text":
					textNode = linkOrTextNode;
					isValid = isValidURL(linkOrTextNode.value);
					url = linkOrTextNode.value;
					break;
			}

			if (textNode?.type !== "text") {
				return;
			}

			// Check if the URL is valid
			if (!isValid) {
				return;
			}

			if (url === undefined) {
				return;
			}

			let title = textNode.value ?? url;
			const { host } = parseURL(url);

			promises.push(async () => {
				let description = "";
				let ogImageUrl: string | undefined;

				try {
					const html = await fetcher(url, { timeout });

					if (html === undefined || html === "") {
						throw new Error("HTML content is empty");
					}

					const metadata = readOpenGraph(html);

					title = metadata.title ?? title;
					description = metadata.description ?? description;
					ogImageUrl = metadata.image;
				} catch (error) {
					const message =
						error instanceof Error ? error.message : "An error occurred";
					consola.error(LOG_PREFIX, message);
				}

				// Separate from the block above so that a bad image costs the card
				// its thumbnail only, not the title and description.
				if (ogImageUrl && imageChecker) {
					try {
						if (!(await imageChecker(ogImageUrl, { pageUrl: url, timeout }))) {
							ogImageUrl = undefined;
						}
					} catch (error) {
						ogImageUrl = undefined;
						const message =
							error instanceof Error ? error.message : "An error occurred";
						consola.warn(LOG_PREFIX, "Thumbnail left out:", message);
					}
				}

				// The card is emitted as raw HTML, so every value interpolated into
				// it is escaped here rather than at the point it is read. The title,
				// the description and the image URL all come from the linked page,
				// which is somebody else's.
				const encodedTitle = he.encode(title);
				const encodedDescription = he.encode(description);
				const encodedHost = he.encode(host ?? "");

				node.data = {
					hName: "a",
					hProperties: {
						class: `${classPrefix}-link`,
						href: url,
						target: "_blank",
						// hast types `rel` as a token list; it serializes back to
						// `rel="noopener noreferrer nofollow"`.
						rel: ["noopener", "noreferrer", "nofollow"],
					},
				};

				const thumbnail = ogImageUrl
					? `
  <div class="${encodedClassPrefix}-thumbnail">
    <img src="${he.encode(ogImageUrl)}" alt="${encodedTitle}" class="${encodedClassPrefix}-thumbnail-image">
  </div>
`
					: "";

				node.children = [
					{
						type: "html",
						value: `
  <div class="${encodedClassPrefix}-main">
    <div class="${encodedClassPrefix}-title">${encodedTitle}</div>
    <div class="${encodedClassPrefix}-description">
      ${encodedDescription}
    </div>
    <div class="${encodedClassPrefix}-meta">
      <img class="${encodedClassPrefix}-favicon" src="https://www.google.com/s2/favicons?domain=${encodedHost}" alt="${encodedHost} favicon image" width="14" height="14">
      ${encodedHost}
    </div>
  </div>
  ${thumbnail}
            `,
					},
				];
			});
		});

		try {
			await Promise.all(promises.map((promise) => promise()));
		} catch (error) {
			consola.error(LOG_PREFIX, error);
		}
		return tree;
	};
};
export default RemarkLinkToCard;
