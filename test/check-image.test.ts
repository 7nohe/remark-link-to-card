import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import remarkHtml from "remark-html";
import remarkParse from "remark-parse";
import { unified } from "unified";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import RemarkLinkToCard, { type LinkCardImageChecker } from "../src";

const PAGE_URL = "https://example.com/article";

const render = async (
	ogImage: string | undefined,
	options: { checkImage?: boolean | LinkCardImageChecker; timeout?: number },
) => {
	const file = await unified()
		.use(remarkParse)
		.use(RemarkLinkToCard, {
			fetcher: async () => `
<meta property="og:title" content="Page title" />
<meta property="og:description" content="Page description" />
${ogImage ? `<meta property="og:image" content="${ogImage}" />` : ""}
`,
			...options,
		})
		.use(remarkHtml, { sanitize: false })
		.process(`${PAGE_URL}\n`);

	return String(file);
};

const THUMBNAIL = "markdown-link-card-thumbnail";

const expectCardWithoutThumbnail = (html: string) => {
	expect(html).not.toContain(THUMBNAIL);
	expect(html).toContain("Page title");
	expect(html).toContain("Page description");
};

/**
 * The built-in check is about response headers, so it runs against a real
 * server rather than a stubbed client.
 */
describe("checkImage: true", () => {
	const responses: Record<string, [number, Record<string, string>]> = {
		"/plain.png": [200, { "content-type": "image/png" }],
		"/cross-origin.png": [
			200,
			{
				"content-type": "image/png",
				"cross-origin-resource-policy": "cross-origin",
			},
		],
		"/same-origin.png": [
			200,
			{
				"content-type": "image/png",
				"cross-origin-resource-policy": "same-origin",
			},
		],
		"/same-site.png": [
			200,
			{
				"content-type": "image/png",
				"cross-origin-resource-policy": "same-site",
			},
		],
		"/octet-stream.png": [200, { "content-type": "application/octet-stream" }],
		"/error-page.png": [200, { "content-type": "text/html; charset=utf-8" }],
		"/missing.png": [404, { "content-type": "image/png" }],
	};

	let server: Server;
	let origin: string;
	let requests: string[] = [];

	beforeAll(async () => {
		server = createServer((request, response) => {
			const path = request.url ?? "";
			requests.push(path);

			// Left unanswered, for the timeout.
			if (path === "/hangs.png") {
				return;
			}

			const [status, headers] = responses[path];
			response.writeHead(status, headers).end("image");
		});

		await new Promise<void>((resolve) => {
			server.listen(0, "127.0.0.1", resolve);
		});
		origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
	});

	afterAll(async () => {
		server.closeAllConnections();
		await new Promise((resolve) => server.close(resolve));
	});

	it.each(["/plain.png", "/cross-origin.png", "/octet-stream.png"])(
		"keeps the thumbnail for %s",
		async (path) => {
			const html = await render(origin + path, { checkImage: true });

			expect(html).toContain(THUMBNAIL);
			expect(html).toContain("Page title");
		},
	);

	it.each([
		"/same-origin.png",
		"/same-site.png",
		"/error-page.png",
		"/missing.png",
	])("leaves the thumbnail out for %s", async (path) => {
		expectCardWithoutThumbnail(
			await render(origin + path, { checkImage: true }),
		);
	});

	it("leaves the thumbnail out when the image does not answer in time", async () => {
		expectCardWithoutThumbnail(
			await render(`${origin}/hangs.png`, { checkImage: true, timeout: 100 }),
		);
	});

	it("leaves the thumbnail out when the URL cannot be requested", async () => {
		expectCardWithoutThumbnail(
			await render("/relative.png", { checkImage: true }),
		);
	});

	it("does not request the image unless asked to", async () => {
		requests = [];

		const html = await render(`${origin}/same-origin.png`, {});

		expect(html).toContain(THUMBNAIL);
		expect(requests).toEqual([]);
	});
});

describe("checkImage with a function", () => {
	it("passes the image, the page and the resolved timeout", async () => {
		const calls: unknown[] = [];

		const html = await render("https://example.com/og.png", {
			checkImage: async (imageUrl, context) => {
				calls.push([imageUrl, context]);
				return true;
			},
			timeout: 1234,
		});

		expect(html).toContain(THUMBNAIL);
		expect(calls).toEqual([
			["https://example.com/og.png", { pageUrl: PAGE_URL, timeout: 1234 }],
		]);
	});

	it("leaves the thumbnail out when it resolves to false", async () => {
		expectCardWithoutThumbnail(
			await render("https://example.com/og.png", {
				checkImage: async () => false,
			}),
		);
	});

	it("leaves the thumbnail out when it throws", async () => {
		expectCardWithoutThumbnail(
			await render("https://example.com/og.png", {
				checkImage: async () => {
					throw new Error("checker unavailable");
				},
			}),
		);
	});

	it("is not called for a page without an image", async () => {
		let called = false;

		await render(undefined, {
			checkImage: async () => {
				called = true;
				return true;
			},
		});

		expect(called).toBe(false);
	});
});
