self.onmessage = ({ data }) => {
  if (data.type === 'init') {
    importScripts(data.greenUrl);
    return;
  }

  const { id, width, height, buffer } = data;
  try {
    const result = removeGreen(new Uint8ClampedArray(buffer), width, height);
    self.postMessage({ id, ...result }, result.pixels ? [result.pixels] : []);
  } catch (error) {
    self.postMessage({ id, error: String(error) });
  }
};
