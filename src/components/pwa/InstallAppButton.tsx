import { useState } from 'react';
import { Download, MoreVertical, PlusSquare, Share } from 'lucide-react';
import { Button, buttonVariants } from '../ui/button';
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from '../ui/dialog';
import { useToast } from '../ui';
import { isIosDevice, usePwaInstall } from '../../lib/pwa';
import { cn } from '../../lib/utils';

export function InstallAppButton({ className }: { className?: string }) {
  const { canInstall, promptInstall, dismissInstall } = usePwaInstall();
  const [instructions, setInstructions] = useState(false);
  const toast = useToast();

  if (!canInstall) return null;

  async function install() {
    const result = await promptInstall();
    if (result === 'instructions') { setInstructions(true); return; }
    if (result === 'accepted') { toast('InternshipNode is being installed.'); return; }
    if (result === 'dismissed') { dismissInstall(); return; }
    setInstructions(true);
  }

  return (
    <>
      <button
        type="button"
        className={cn(buttonVariants({ variant: 'outline', size: 'icon-lg' }), 'h-9 w-9', className)}
        onClick={() => void install()}
        aria-label="Install InternshipNode app"
        title="Install app"
      >
        <Download aria-hidden />
      </button>
      <Dialog open={instructions} onOpenChange={setInstructions}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Install InternshipNode</DialogTitle>
            <DialogDescription>
              Install the app for a standalone window, quicker launches and offline access to pages you have already opened.
            </DialogDescription>
          </DialogHeader>
          {isIosDevice() ? (
            <ol className="flex flex-col gap-3 text-sm">
              <li className="flex items-start gap-3"><Share className="mt-0.5 size-4 shrink-0" aria-hidden /><span>Open this site in Safari, then tap the <strong>Share</strong> button.</span></li>
              <li className="flex items-start gap-3"><PlusSquare className="mt-0.5 size-4 shrink-0" aria-hidden /><span>Choose <strong>Add to Home Screen</strong>.</span></li>
              <li className="flex items-start gap-3"><Download className="mt-0.5 size-4 shrink-0" aria-hidden /><span>Confirm <strong>Add</strong>. InternshipNode will appear on your Home Screen.</span></li>
            </ol>
          ) : (
            <ol className="flex flex-col gap-3 text-sm">
              <li className="flex items-start gap-3"><Download className="mt-0.5 size-4 shrink-0" aria-hidden /><span>In Chrome or Edge, use the install icon in the address bar.</span></li>
              <li className="flex items-start gap-3"><MoreVertical className="mt-0.5 size-4 shrink-0" aria-hidden /><span>Or open the browser menu and choose <strong>Install InternshipNode</strong> / <strong>Add to Home screen</strong>.</span></li>
              <li className="flex items-start gap-3"><Share className="mt-0.5 size-4 shrink-0" aria-hidden /><span>On Android, the browser menu also offers <strong>Install app</strong>.</span></li>
            </ol>
          )}
          <p className="text-xs leading-relaxed text-muted-foreground">Installation is optional. Open the app online once so the core pages are cached for offline use.</p>
          <DialogFooter>
            <Button variant="outline" onClick={() => { dismissInstall(); setInstructions(false); }}>Not now</Button>
            <Button onClick={() => setInstructions(false)}>Got it</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
