import { useEffect, useRef, useState } from "react";
import { callApi } from "../lib/api";
export type PublicImageAssignment = {
	src: string;
	altText: string;
	contentType: string;
	mediaKind?: "image" | "video";
	durationSeconds?: number | null;
};
type PublicImageMap = Record<string, PublicImageAssignment>;
export function usePublicImageAssignments(keys: string[]): PublicImageMap {
	const signature = [...new Set(keys)].sort().join("|");
	const [images, setImages] = useState<PublicImageMap>({});
	useEffect(() => {
		const requested = signature ? signature.split("|") : [];
		if (!requested.length) {
			setImages({});
			return;
		}
		const controller = new AbortController();
		setImages({});
		void callApi<{ images: PublicImageMap }>(
			"getPublicSiteImages",
			{ keys: requested },
			undefined,
			{ signal: controller.signal },
		)
			.then((result) => setImages(result.images ?? {}))
			.catch(() => {
				if (!controller.signal.aborted) setImages({});
			});
		return () => controller.abort();
	}, [signature]);
	return images;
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
					onError={() => setFailedAssignment(true)}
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
				onError={() => setFailedAssignment(true)}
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
					onError={() => setFailedFallback(true)}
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
