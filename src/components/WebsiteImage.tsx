import { useEffect, useRef, useState } from "react";
import { callApi } from "../lib/api";
export type PublicImageAssignment = {
	src: string;
	altText: string;
	contentType: string;
	mediaKind?: "image" | "video";
	durationSeconds?: number | null;
};
export type PublicImageCollection = {
	key: string;
	name: string;
	description?: string | null;
	autoRotate: boolean;
	rotationIntervalMs: number;
	items: (PublicImageAssignment & { sortOrder?: number })[];
};
type PublicImageMap = Record<string, PublicImageAssignment>;
export type PublicImageResponse = {
	images: PublicImageMap;
	collections: Record<string, PublicImageCollection>;
};
export function usePublicImageMedia(keys: string[]): PublicImageResponse {
	const signature = [...new Set(keys)].sort().join("|");
	const [response, setResponse] = useState<PublicImageResponse>({ images: {}, collections: {} });
	useEffect(() => {
		const requested = signature ? signature.split("|") : [];
		if (!requested.length) {
			setResponse({ images: {}, collections: {} });
			return;
		}
		const controller = new AbortController();
		setResponse({ images: {}, collections: {} });
		void callApi<Partial<PublicImageResponse>>(
			"getPublicSiteImages",
			{ keys: requested },
			undefined,
			{ signal: controller.signal },
		)
			.then((result) => setResponse({ images: result.images ?? {}, collections: result.collections ?? {} }))
			.catch(() => {
				if (!controller.signal.aborted) setResponse({ images: {}, collections: {} });
			});
		return () => controller.abort();
	}, [signature]);
	return response;
}
export function usePublicImageAssignments(keys: string[]): PublicImageMap {
	return usePublicImageMedia(keys).images;
}
export function WebsiteImage({
	assignment,
	className = "",
	fallbackLabel,
	fallbackAltText,
	fallbackSrc,
	fallbackSrcSet,
	fallbackPictureClassName = "",
	sizes,
	loading = "lazy",
	fetchPriority = "auto",
	onLoad,
	onError,
}: {
	assignment?: PublicImageAssignment;
	className?: string;
	fallbackLabel: string;
	fallbackAltText?: string;
	fallbackSrc?: string;
	fallbackSrcSet?: string;
	fallbackPictureClassName?: string;
	sizes?: string;
	loading?: "eager" | "lazy";
	fetchPriority?: "high" | "low" | "auto";
	onLoad?: () => void;
	onError?: () => void;
}) {
	const [failedAssignment, setFailedAssignment] = useState(false);
	const [failedFallback, setFailedFallback] = useState(false);
	const videoRef = useRef<HTMLVideoElement>(null);
	useEffect(() => {
		setFailedAssignment(false);
		setFailedFallback(false);
	}, [assignment?.src, fallbackSrc]);
	useEffect(() => {
		const video = videoRef.current;
		if (!video || assignment?.mediaKind !== "video") return;
		const reduced = window.matchMedia(
			"(prefers-reduced-motion: reduce)",
		).matches;
		if (reduced) {
			video.pause();
			return;
		}
		const observer = new IntersectionObserver(
			([entry]) => {
				if (entry.isIntersecting) void video.play().catch(() => undefined);
				else video.pause();
			},
			{ threshold: 0.2 },
		);
		observer.observe(video);
		return () => {
			observer.disconnect();
			video.pause();
		};
	}, [assignment?.src, assignment?.mediaKind]);
	const classes = `website-image ${className}`.trim();
	if (assignment && !failedAssignment) {
		if (
			assignment.mediaKind === "video" ||
			assignment.contentType.startsWith("video/")
		)
			return (
				<video
					ref={videoRef}
					className={classes}
					src={assignment.src}
					aria-label={assignment.altText}
					muted
					loop
					playsInline
					preload={loading === "eager" ? "metadata" : "none"}
					onError={() => { onError?.(); setFailedAssignment(true); }}
					onLoadedData={onLoad}
					/>
			);
		return (
			<img
				className={classes}
				src={assignment.src}
				alt={assignment.altText}
				loading={loading}
					decoding="async"
					fetchPriority={fetchPriority}
					onLoad={onLoad}
					onError={() => { onError?.(); setFailedAssignment(true); }}
				/>
		);
	}
	if (fallbackSrc && !failedFallback)
		return (
			<picture className={fallbackPictureClassName || undefined}>
				{fallbackSrcSet && (
					<source type="image/webp" srcSet={fallbackSrcSet} sizes={sizes} />
				)}
				<img
					className={classes}
					src={fallbackSrc}
					alt={fallbackAltText || fallbackLabel}
					loading={loading}
					decoding="async"
					fetchPriority={fetchPriority}
					onLoad={onLoad}
					onError={() => { onError?.(); setFailedFallback(true); }}
					/>
			</picture>
		);
	return (
		<div
			className={`${classes} website-image--fallback`}
			role="img"
			aria-label={fallbackLabel}
		>
			<span aria-hidden="true" />
			<span aria-hidden="true" />
			<span aria-hidden="true" />
		</div>
	);
}
