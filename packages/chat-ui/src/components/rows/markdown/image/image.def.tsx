import { defineBlock } from '@components/rows/markdown/block-def';
import type { Measured, MeasureCtx } from '@core/define';
import type { ImageLeafLayout } from '@core/layout/layout-types';
import type { ImageBlock } from '@core/markdown/document';
import { Image } from './Image';

/** 16:9 of the column, capped so a tall column doesn't give one image the whole screen. */
const MAX_HEIGHT = 360;
const imageHeight = (width: number) => Math.min(MAX_HEIGHT, Math.round((width * 9) / 16));

export const imageBlockDef = defineBlock<ImageBlock, ImageLeafLayout>({
  kind: 'image',
  margin: () => ({ top: 8, bottom: 8 }),

  measure(block: ImageBlock, ctx: MeasureCtx): Measured<ImageLeafLayout> {
    const height = imageHeight(ctx.width);
    const layout: ImageLeafLayout = {
      kind: 'image',
      id: block.id,
      top: 0,
      height,
      contentWidth: ctx.width,
      raw: block,
    };
    return { height, width: ctx.width, layout };
  },

  Render(props: { node: Measured<ImageLeafLayout> }) {
    const l = props.node.layout;
    return <Image block={l} rawBlock={l.raw} />;
  },
});
