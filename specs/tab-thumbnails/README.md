# Tab thumbnails

The tab overview can show a small picture of a regular web page that is still loaded. A page that cannot be checked keeps its title and local site identity. No file or website request is made for this feature.

| Action | Code | Rule |
|---|---|---|
| Request | BrowserScreen, TabWebView, MaglevBrowserView.applyProps | Only the foreground owner asks for the current live document while the overview is open. |
| Inspect | PageThumbnail, PreviewProbe | Only an attached ordinary WebView with a committed page and a matching isolated main frame may proceed. |
| Draw | PageThumbnail | After visual readiness, read only the WebView. Keep one bounded native bitmap per live tab, with at most three live tabs. |
| Publish | PageThumbnail, TabThumbnailView | The same request and page must still pass after drawing. JS receives no pixels. |
| Invalidate | MaglevBrowserView, PageThumbnail | Cancel and hide on document, permission, input, visibility, history or owner changes, including while callbacks are pending. |

The model covers a single outstanding request, one invalidation, and a late result. It abstracts the guards as one decision and cannot classify the content of arbitrary websites. Never treat an HTTPS URL alone as approval. On Android check a static public article, a page with a password field, private tabs, a reload, a menu opened during loading, switching apps and closing the overview during capture. Check with Site icons on and off.
