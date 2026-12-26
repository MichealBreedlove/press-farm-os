import { APP_URL } from "@/lib/constants";

/**
 * Micheal's PRESS email signature (his wording, 2026-12-26), for mail the
 * site sends in his name. Laid out like his Outlook one: the PRESS wordmark,
 * name and title on the left, address and phone on the right.
 */
export const SIGNATURE_TEXT = [
  "Micheal Breedlove",
  "",
  "PRESS Restaurant | Culinary Farm Manager",
  "587 St. Helena Highway | St. Helena, CA | 94574",
  "O 707-967-0550",
  "www.pressnapavalley.com | @pressnapavalley",
].join("\n");

const link = 'style="color:#1f2a24;text-decoration:none"';

/** Table and inline styles only, so Outlook draws it. The wordmark's alt text stands in when images are blocked. */
export const SIGNATURE_HTML = [
  '<table role="presentation" cellpadding="0" cellspacing="0" border="0" style="border-collapse:collapse;margin-top:24px;font-family:Arial,Helvetica,sans-serif;font-size:13px;line-height:19px;color:#1f2a24"><tr>',
  '<td style="padding:4px 18px 4px 0;vertical-align:middle;border-right:2px solid #8a8d88">',
  `<img src="${APP_URL}/assets/restaurants/press.png" width="144" height="15" alt="PRESS" style="display:block;border:0;margin:0 0 14px;font-size:16px;letter-spacing:8px;color:#000000">`,
  "MICHEAL BREEDLOVE<br>Culinary Farm Manager</td>",
  '<td style="padding:4px 0 4px 18px;vertical-align:middle">',
  "587 St. Helena Hwy<br>St. Helena, CA 94574<br>",
  `O <a href="tel:+17079670550" ${link}>707-967-0550</a><br>`,
  `<a href="https://www.pressnapavalley.com" ${link}>www.pressnapavalley.com</a><br>`,
  `<a href="https://www.instagram.com/pressnapavalley/" ${link}>@pressnapavalley</a></td>`,
  "</tr></table>",
].join("");
