import { style } from '@vanilla-extract/css';
import { vars } from '@styles/theme.css';

export const imageWrapper = style({
  position: 'absolute',
  inset: 0,
  overflow: 'hidden',
  borderRadius: vars.radiusLg,
  border: `1px solid ${vars.border}`,
  cursor: 'pointer',
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'flex-start',
  ':hover': {
    borderColor: vars.fgMuted,
  },
});

export const imageFit = style({
  maxWidth: '100%',
  maxHeight: '100%',
  objectFit: 'contain',
  display: 'block',
});

export const imageNote = style({
  fontFamily: vars.fontSans,
  fontSize: '12px',
  color: vars.fgPassive,
  padding: '0 12px',
});
