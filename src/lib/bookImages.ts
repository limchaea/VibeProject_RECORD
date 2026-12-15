/** Prefer YES24's high resolution product image while keeping other providers' URLs intact. */
export function highResolutionBookImage(url: string | undefined | null): string {
    if (!url) return '';
    try {
        const parsed = new URL(url);
        if (parsed.hostname === 'image.yes24.com') {
            parsed.pathname = parsed.pathname.replace(/\/(?:S|M|L|XL)$/i, '/XL');
            return parsed.toString();
        }
    } catch {
        // Keep non-URL image references untouched.
    }
    return url;
}
