let cvPromise: Promise<any> | null = null;

export function loadOpenCv(): Promise<any> {
  if (cvPromise) {
    return cvPromise;
  }

  cvPromise = (async () => {
    try {
      const modName = '@techstark/opencv-js';
      const importedModule = (window as any).cv
        ? (window as any).cv
        : await (Function('m', 'return import(m)')(modName));

      const candidate: unknown =
        (importedModule as any).default ?? importedModule;

      let cv: any;

      if (typeof candidate === 'function') {
        const initializeOpenCv = candidate as () => Promise<any> | any;
        cv = await initializeOpenCv();
      } else {
        cv = await Promise.resolve(candidate);
      }

      if (cv && typeof cv.then === 'function') {
        cv = await cv;
      }

      if (cv.Mat && cv.imread) {
        return cv;
      }

      return await new Promise((resolve, reject) => {
        if (cv.onRuntimeInitialized !== undefined) {
          const original = cv.onRuntimeInitialized;
          cv.onRuntimeInitialized = () => {
            if (original) original();
            resolve(cv);
          };
        } else {
          let attempts = 0;
          const interval = setInterval(() => {
            if (cv.Mat && cv.imread) {
              clearInterval(interval);
              resolve(cv);
            }
            attempts++;
            if (attempts > 100) { 
              clearInterval(interval);
              reject(new Error("OpenCV initialization timeout"));
            }
          }, 50);
        }
      });
    } catch (err) {
      cvPromise = null;
      throw err;
    }
  })();

  return cvPromise;
}
