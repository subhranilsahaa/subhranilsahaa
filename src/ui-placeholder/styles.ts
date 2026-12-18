import type React from 'react';

export const boxStyle: React.CSSProperties = {
  border: '1px solid #888',
  padding: '10px',
  marginBottom: '12px',
};

export const rowStyle: React.CSSProperties = {
  display: 'flex',
  flexWrap: 'wrap',
  gap: '8px',
  alignItems: 'center',
  marginTop: '6px',
  marginBottom: '6px',
};

export const touchTargetStyle: React.CSSProperties = {
  minHeight: '44px',
  minWidth: '44px',
  padding: '8px 12px',
  fontSize: '14px',
  cursor: 'pointer',
};

export const inputStyle: React.CSSProperties = {
  minHeight: '44px',
  padding: '6px 8px',
  fontSize: '14px',
  maxWidth: '100%',
  boxSizing: 'border-box',
};
