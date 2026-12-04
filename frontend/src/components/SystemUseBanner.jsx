import React from "react";
import { useContent } from "../lib/content";
import ContentMarkdown from "./ContentMarkdown";
import { Icon } from "./kit";

// Pre-authentication System Use Notice (NEW-FEAT §3.1, NIST SP 800-53 AC-8).
// Shown on Login and Register above the form, before any credentials are
// entered. The text is the NOTICE_BANNER content item (Settings → Content);
// the full notice and the acknowledgment are in SystemUseNotice.jsx.
export default function SystemUseBanner() {
  const banner = useContent("NOTICE_BANNER");
  if (!banner) return null;
  return (
    <div role="note" aria-label="System use notice" className="ov-usebanner">
      <Icon name="progress.shield" size={16} />
      <ContentMarkdown variant="inline">{banner.body}</ContentMarkdown>
    </div>
  );
}
