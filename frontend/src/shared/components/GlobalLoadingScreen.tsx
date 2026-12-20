import { Box, Image } from '@mantine/core';

/*
From Uiverse.io by Juanes200122 - https://uiverse.io/Juanes200122/funny-frog-63
MIT License, Copyright (c) css-loader - https://cssloaders.github.io/
*/

const loaderStyles = `
@keyframes aeris-orbit-rotation {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(360deg);
  }
}
@keyframes aeris-orbit-rotation-back {
  0% {
    transform: rotate(0deg);
  }
  100% {
    transform: rotate(-360deg);
  }
}

.aeris-orbit-loader {
  width: 120px;
  height: 120px;
  border: 4px dotted #fdba74;
  border-style: solid solid dotted dotted;
  border-radius: 50%;
  display: inline-block;
  position: relative;
  box-sizing: border-box;
  animation: aeris-orbit-rotation 2s linear infinite;
}
.aeris-orbit-loader::after {
  content: "";
  box-sizing: border-box;
  position: absolute;
  left: 0;
  right: 0;
  top: 0;
  bottom: 0;
  margin: auto;
  border: 4px dotted #ff3d00;
  border-style: solid solid dotted;
  width: 72px;
  height: 72px;
  border-radius: 50%;
  animation: aeris-orbit-rotation-back 1s linear infinite;
  transform-origin: center center;
}
`;

/**
 * Global branded loading screen shown while the session is being restored.
 * Replaces page-shaped skeletons to avoid flashing the wrong page shell
 * (e.g. dashboard) before the actual route resolves.
 */
export function GlobalLoadingScreen() {
  return (
    <Box
      aria-busy="true"
      aria-label="Loading AERIS"
      role="status"
      style={{
        minHeight: '100dvh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexDirection: 'column',
        gap: 0,
        background: 'var(--mantine-color-body)',
      }}
    >
      <style>{loaderStyles}</style>

      <Box
        style={{
          position: 'relative',
          width: 120,
          height: 120,
          display: 'grid',
          placeItems: 'center',
        }}
      >
        <span className="aeris-orbit-loader" />
        <Image
          src="/icon.png"
          alt="AERIS"
          w={44}
          h={44}
          fit="contain"
          style={{
            position: 'absolute',
            pointerEvents: 'none',
            userSelect: 'none',
          }}
        />
      </Box>

    </Box>
  );
}