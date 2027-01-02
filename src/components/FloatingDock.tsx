import { usePublishedSiteSettings } from '../lib/usePublishedSiteSettings';
import { isSiteFeatureEnabled, whatsappChatUrl } from '../lib/siteSettings';
import { PwaStatus } from './pwa/PwaStatus';

function WhatsAppMark() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" focusable="false" className="size-6">
      <path
        fill="currentColor"
        d="M20.5 3.5A11.9 11.9 0 0 0 12 0 12 12 0 0 0 1.7 17.8L0 24l6.4-1.7A12 12 0 1 0 20.5 3.5ZM12 21.8a9.8 9.8 0 0 1-5-1.4l-.4-.2-3.8 1 1-3.7-.2-.4a9.8 9.8 0 1 1 8.4 4.7Zm5.4-7.3c-.3-.2-1.8-.9-2-.9-.3-.1-.5-.2-.7.2l-1 1.2c-.2.2-.4.3-.7.1-1.8-.9-3-1.6-4.1-3.6-.3-.5.3-.5.8-1.6.1-.2 0-.4 0-.6l-.9-2.1c-.2-.6-.5-.5-.7-.5h-.6c-.2 0-.6.1-.9.4-.3.3-1.1 1.1-1.1 2.7s1.1 3.1 1.3 3.3c.2.2 2.2 3.4 5.4 4.7 2 .9 2 .6 2.4.6.4 0 1.3-.5 1.5-1 .2-.5.2-.9.1-1-.1-.2-.3-.3-.6-.4Z"
      />
    </svg>
  );
}

/**
 * One fixed layer for every floating control on the site.
 *
 * The online indicator and the WhatsApp button used to be mounted in different
 * places (App root and inside the footer). On phones the footer's own layout
 * and the page's horizontal-overflow rules made them drift with the content.
 * Rendering them from a single `position: fixed` dock anchored to the viewport
 * keeps them in one stable spot on every page and every screen size.
 */
export function FloatingDock() {
  const { settings } = usePublishedSiteSettings();
  const whatsappUrl = isSiteFeatureEnabled(settings, 'whatsappContact')
    ? whatsappChatUrl(settings.whatsappNumber, settings.whatsappMessage)
    : null;

  return (
    <div className="floating-dock print:hidden">
      <PwaStatus />
      {whatsappUrl && (
        <a
          className="floating-dock__whatsapp"
          href={whatsappUrl}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with InternshipNode on WhatsApp"
          title="Chat with us on WhatsApp"
        >
          <WhatsAppMark />
        </a>
      )}
    </div>
  );
}
