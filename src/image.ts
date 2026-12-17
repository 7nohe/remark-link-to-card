import { ofetch } from "ofetch";

/**
 * Decides whether a page's `og:image` may be used as the card's thumbnail.
 *
 * Resolve to `false` to leave the thumbnail out. Throwing does the same and
 * logs the error, so it is the way to say why.
 */
export type LinkCardImageChecker = (
	imageUrl: string,
	context: { pageUrl: string; timeout: number },
) => Promise<boolean>;

/**
 * Requests the image and rejects it if a browser showing the card on another
 * site could not display it.
 *
 * `Cross-Origin-Resource-Policy` is enforced by the browser alone: a server
 * gets a 200 and a perfectly good image either way, so the header has to be
 * read rather than inferred from the response.
 */
export const defaultImageChecker: LinkCardImageChecker = async (
	imageUrl,
	{ timeout },
) => {
	// A browser resolves a protocol-relative URL against the page it is on;
	// there is no page here, so it needs a scheme.
	const url = imageUrl.startsWith("//") ? `https:${imageUrl}` : imageUrl;

	// GET rather than HEAD, which some hosts answer with an error. Streaming
	// lets the body be dropped once the headers are in.
	const response = await ofetch.raw(url, { timeout, responseType: "stream" });
	await response.body?.cancel();

	const policy = response.headers
		.get("cross-origin-resource-policy")
		?.trim()
		.toLowerCase();

	if (policy === "same-origin" || policy === "same-site") {
		throw new Error(
			`${imageUrl} cannot be embedded on other sites (Cross-Origin-Resource-Policy: ${policy})`,
		);
	}

	// An error page served with a 200. Anything else is left to the browser,
	// which displays images sent as `application/octet-stream` too.
	const contentType = response.headers.get("content-type");

	if (contentType?.trim().toLowerCase().startsWith("text/")) {
		throw new Error(`${imageUrl} is not an image (${contentType})`);
	}

	return true;
};
