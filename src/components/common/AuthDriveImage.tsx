import React, { useEffect, useRef } from "react";
import { useAuthenticatedDriveUrl } from "../../utils/apiAuthClient";

type AuthDriveImageProps = React.ImgHTMLAttributes<HTMLImageElement>;

/**
 * Drop-in <img> replacement that fetches protected `/api/drive-*` URLs
 * with the Firebase ID token in the Authorization header and renders a local blob URL.
 */
export const AuthDriveImage = React.forwardRef<HTMLImageElement, AuthDriveImageProps>(
  ({ src, onError, ...rest }, ref) => {
    const { resolvedSrc, error } = useAuthenticatedDriveUrl(src);
    const onErrorRef = useRef(onError);
    onErrorRef.current = onError;

    useEffect(() => {
      if (error && onErrorRef.current) {
        onErrorRef.current({} as React.SyntheticEvent<HTMLImageElement, Event>);
      }
    }, [error]);

    if (!resolvedSrc) {
      return null;
    }

    return <img ref={ref} src={resolvedSrc} onError={onError} {...rest} />;
  }
);

AuthDriveImage.displayName = "AuthDriveImage";
