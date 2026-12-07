import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MantineProvider } from '@mantine/core';
import { ModalFooter } from './src/shared/components/modals/ModalFooter';

const html = renderToStaticMarkup(
  <MantineProvider>
    <ModalFooter onCancel={() => {}} onConfirm={() => {}} />
  </MantineProvider>
);

console.log(html);
