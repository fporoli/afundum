/** The HTML another website (WordPress, Wix, Jimdo: "embed HTML") puts in to show a piece of the organization's website. */
export function embedCode(src: string, title: string, height: number): string {
  const attr = (v: string) => v.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
  return `<iframe src="${attr(src)}" title="${attr(title)}" style="width:100%;height:${height}px;border:0" loading="lazy"></iframe>`;
}
