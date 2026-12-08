/**
 * Image — a markdown image shown as a fixed-height preview. The host resolves `src` (a workspace
 * path becomes a data URL) through `resolveImage`; a click opens a workspace file in the editor
 * or an external URL in the browser.
 */

import { useCommands } from '@components/contexts/CommandsContext';
import { BlockFrame } from '@components/engine/block-frame';
import type { ImageLaidOut } from '@core/layout/layout-types';
import type { ImageBlock } from '@core/markdown/document';
import { Show, createEffect, createSignal } from 'solid-js';
import { imageFit, imageNote, imageWrapper } from './image.css';

export type ImageProps = {
  block: ImageLaidOut;
  rawBlock: ImageBlock;
};

const DIRECT = /^(https?:|data:image\/|blob:)/i;

export function Image(props: ImageProps) {
  const commands = useCommands();
  const [shown, setShown] = createSignal<string | null>(null);
  const [failed, setFailed] = createSignal(false);

  createEffect(() => {
    const src = props.rawBlock.src;
    setShown(null);
    setFailed(false);
    const resolve = commands().resolveImage;
    if (!resolve) {
      if (DIRECT.test(src)) setShown(src);
      else setFailed(true);
      return;
    }
    let cancelled = false;
    void resolve(src)
      .then((url) => {
        if (cancelled) return;
        if (url) setShown(url);
        else setFailed(true);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  });

  function open(event: Event) {
    event.stopPropagation();
    const src = props.rawBlock.src;
    const viewable = shown();
    if (viewable && commands().onOpenImage) {
      commands().onOpenImage?.({ src: viewable, alt: props.rawBlock.alt, blockId: props.block.id });
      return;
    }
    const target = commands().classifyLink?.(src);
    if (target?.kind === 'workspace-file') {
      commands().onOpenFile?.({ path: target.path, itemId: props.block.id, source: 'prose-link' });
    } else if (/^https?:/i.test(src)) {
      window.open(src, '_blank', 'noopener');
    }
  }

  return (
    <BlockFrame layout={props.block}>
      <div
        class={imageWrapper}
        role="button"
        aria-label={props.rawBlock.alt || 'Open image'}
        tabIndex={0}
        onClick={open}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') open(e);
        }}
      >
        <Show
          when={shown()}
          fallback={
            <span class={imageNote}>
              {failed() ? `Couldn't load ${props.rawBlock.alt || 'image'}` : 'Loading image…'}
            </span>
          }
        >
          {(url) => <img class={imageFit} src={url()} alt={props.rawBlock.alt} />}
        </Show>
      </div>
    </BlockFrame>
  );
}
