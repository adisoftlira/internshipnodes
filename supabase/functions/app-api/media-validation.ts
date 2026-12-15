export const MAX_MEDIA_IMAGE_BYTES = 20 * 1024 * 1024;
export const MAX_MEDIA_VIDEO_BYTES = 50 * 1024 * 1024;
export const MAX_MEDIA_VIDEO_SECONDS = 10;
export const MAX_MEDIA_IMAGE_PIXELS = 40_000_000;

const extensionTypes: Record<string, string> = {
	".jpg": "image/jpeg",
	".jpeg": "image/jpeg",
	".png": "image/png",
	".webp": "image/webp",
	".gif": "image/gif",
	".avif": "image/avif",
	".mp4": "video/mp4",
	".webm": "video/webm",
};

export type MediaImageMetadata = {
	fileName: string;
	contentType: string;
	size: number;
	extension: string;
};

export type ImageDimensions = {
	widthPx: number | null;
	heightPx: number | null;
};
export type MediaInspection = ImageDimensions & {
	durationSeconds: number | null;
};

export class MediaValidationError extends Error {
	constructor(message: string) {
		super(message);
		this.name = "MediaValidationError";
	}
}

export function configuredMediaMaxBytes(value: string | undefined): number {
	if (value === undefined || value.trim() === "") return MAX_MEDIA_IMAGE_BYTES;
	const bytes = Number(value);
	if (
		!Number.isSafeInteger(bytes) ||
		bytes < 1 ||
		bytes > MAX_MEDIA_IMAGE_BYTES
	) {
		throw new MediaValidationError(
			`MEDIA_IMAGE_MAX_BYTES must be a whole number between 1 and ${MAX_MEDIA_IMAGE_BYTES}.`,
		);
	}
	return bytes;
}

export function validateMediaMetadata(
	fileName: unknown,
	contentType: unknown,
	size: unknown,
	imageMaxBytes = MAX_MEDIA_IMAGE_BYTES,
	videoMaxBytes = MAX_MEDIA_VIDEO_BYTES,
): MediaImageMetadata {
	const type =
		typeof contentType === "string" ? contentType.trim().toLowerCase() : "";
	if (type.startsWith("image/"))
		return validateMediaImageMetadata(fileName, type, size, imageMaxBytes);
	if (!["video/mp4", "video/webm"].includes(type))
		throw new MediaValidationError(
			"Only JPEG, PNG, WebP, GIF, MP4, and WebM media are supported.",
		);
	if (
		typeof fileName !== "string" ||
		fileName.trim().length < 1 ||
		fileName.trim().length > 255
	)
		throw new MediaValidationError("The file name is invalid.");
	const normalizedName =
		fileName.trim().replaceAll("\\", "/").split("/").pop() ?? "";
	const ext = /\.[a-z0-9]+$/i.exec(normalizedName)?.[0].toLowerCase() ?? "";
	if (extensionTypes[ext] !== type)
		throw new MediaValidationError(
			"The file extension does not match its content type.",
		);
	const numericSize = typeof size === "number" ? size : Number(size);
	if (
		!Number.isSafeInteger(numericSize) ||
		numericSize < 1 ||
		numericSize > videoMaxBytes
	)
		throw new MediaValidationError(
			`The video must be between 1 byte and ${Math.ceil(videoMaxBytes / (1024 * 1024))} MiB.`,
		);
	return {
		fileName: normalizedName,
		contentType: type,
		size: numericSize,
		extension: ext,
	};
}

export function configuredMediaVideoMaxBytes(
	value: string | undefined,
): number {
	if (value === undefined || value.trim() === "") return MAX_MEDIA_VIDEO_BYTES;
	const bytes = Number(value);
	if (
		!Number.isSafeInteger(bytes) ||
		bytes < 1 ||
		bytes > MAX_MEDIA_VIDEO_BYTES
	)
		throw new MediaValidationError(
			`MEDIA_VIDEO_MAX_BYTES must be a whole number between 1 and ${MAX_MEDIA_VIDEO_BYTES}.`,
		);
	return bytes;
}

export function validateMediaImageMetadata(
	fileName: unknown,
	contentType: unknown,
	size: unknown,
	maxBytes = MAX_MEDIA_IMAGE_BYTES,
): MediaImageMetadata {
	if (
		!Number.isSafeInteger(maxBytes) ||
		maxBytes < 1 ||
		maxBytes > MAX_MEDIA_IMAGE_BYTES
	) {
		throw new MediaValidationError(
			"The configured image size limit is invalid.",
		);
	}
	if (
		typeof fileName !== "string" ||
		fileName.trim().length < 1 ||
		fileName.trim().length > 255
	) {
		throw new MediaValidationError("The file name is invalid.");
	}
	const normalizedName =
		fileName.trim().replaceAll("\\", "/").split("/").pop() ?? "";
	if (
		!normalizedName ||
		normalizedName === "." ||
		normalizedName === ".." ||
		/[\u0000-\u001f\u007f]/.test(normalizedName)
	) {
		throw new MediaValidationError("The file name is invalid.");
	}
	const extMatch = /\.[a-z0-9]+$/i.exec(normalizedName);
	const ext = extMatch?.[0].toLowerCase() ?? "";
	if (
		typeof contentType !== "string" ||
		extensionTypes[ext] !== contentType.trim().toLowerCase() ||
		!contentType.trim().toLowerCase().startsWith("image/")
	) {
		throw new MediaValidationError(
			"The file extension does not match a supported image type.",
		);
	}
	const normalizedType = contentType.trim().toLowerCase();
	const numericSize = typeof size === "number" ? size : Number(size);
	if (
		!Number.isSafeInteger(numericSize) ||
		numericSize < 1 ||
		numericSize > maxBytes
	) {
		throw new MediaValidationError(
			`The image must be between 1 byte and ${Math.ceil(maxBytes / (1024 * 1024))} MiB.`,
		);
	}
	return {
		fileName: normalizedName,
		contentType: normalizedType,
		size: numericSize,
		extension: ext,
	};
}

function failFormat(): never {
	throw new MediaValidationError(
		"The file contents are not a supported, valid image. Choose a JPEG, PNG, WebP, GIF, or AVIF image.",
	);
}

function byte(bytes: Uint8Array, offset: number): number {
	return bytes[offset] ?? -1;
}
function ascii(bytes: Uint8Array, offset: number, length: number): string {
	return String.fromCharCode(...bytes.subarray(offset, offset + length));
}
function u16be(bytes: Uint8Array, offset: number): number {
	return (byte(bytes, offset) << 8) | byte(bytes, offset + 1);
}
function u16le(bytes: Uint8Array, offset: number): number {
	return byte(bytes, offset) | (byte(bytes, offset + 1) << 8);
}
function u24le(bytes: Uint8Array, offset: number): number {
	return (
		byte(bytes, offset) |
		(byte(bytes, offset + 1) << 8) |
		(byte(bytes, offset + 2) << 16)
	);
}
function u32be(bytes: Uint8Array, offset: number): number {
	return (
		byte(bytes, offset) * 0x1000000 +
		(byte(bytes, offset + 1) << 16) +
		(byte(bytes, offset + 2) << 8) +
		byte(bytes, offset + 3)
	);
}
function u32le(bytes: Uint8Array, offset: number): number {
	return (
		(byte(bytes, offset) |
			(byte(bytes, offset + 1) << 8) |
			(byte(bytes, offset + 2) << 16) |
			(byte(bytes, offset + 3) << 24)) >>>
		0
	);
}

function dimensions(
	width: number | null,
	height: number | null,
): ImageDimensions {
	if (width === null && height === null)
		return { widthPx: null, heightPx: null };
	if (
		width === null ||
		height === null ||
		!Number.isSafeInteger(width) ||
		!Number.isSafeInteger(height) ||
		width < 1 ||
		height < 1 ||
		width > 30_000 ||
		height > 30_000 ||
		width * height > MAX_MEDIA_IMAGE_PIXELS
	) {
		throw new MediaValidationError(
			"The image dimensions exceed the allowed limit or are invalid.",
		);
	}
	return { widthPx: width, heightPx: height };
}

function inspectPng(bytes: Uint8Array): ImageDimensions {
	const signature = [137, 80, 78, 71, 13, 10, 26, 10];
	if (
		bytes.length < 45 ||
		signature.some((value, index) => byte(bytes, index) !== value)
	)
		return failFormat();
	let offset = 8;
	let width: number | null = null;
	let height: number | null = null;
	let seenData = false;
	let seenEnd = false;
	let chunks = 0;
	while (offset + 12 <= bytes.length && chunks++ < 10_000) {
		const length = u32be(bytes, offset);
		const type = ascii(bytes, offset + 4, 4);
		const end = offset + 12 + length;
		if (end > bytes.length) return failFormat();
		if (chunks === 1) {
			if (type !== "IHDR" || length !== 13) return failFormat();
			width = u32be(bytes, offset + 8);
			height = u32be(bytes, offset + 12);
		} else if (type === "IHDR") return failFormat();
		if (type === "IDAT" && length > 0) seenData = true;
		if (type === "IEND") {
			if (length !== 0 || end !== bytes.length) return failFormat();
			seenEnd = true;
			break;
		}
		offset = end;
	}
	if (!seenData || !seenEnd) return failFormat();
	return dimensions(width, height);
}

function inspectJpeg(bytes: Uint8Array): ImageDimensions {
	if (
		bytes.length < 12 ||
		byte(bytes, 0) !== 0xff ||
		byte(bytes, 1) !== 0xd8 ||
		byte(bytes, bytes.length - 2) !== 0xff ||
		byte(bytes, bytes.length - 1) !== 0xd9
	)
		return failFormat();
	const sof = new Set([
		0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce,
		0xcf,
	]);
	let offset = 2;
	let width: number | null = null;
	let height: number | null = null;
	let segments = 0;
	while (offset < bytes.length - 2 && segments++ < 20_000) {
		if (byte(bytes, offset) !== 0xff) return failFormat();
		while (byte(bytes, offset) === 0xff) offset += 1;
		const marker = byte(bytes, offset++);
		if (marker === 0xd9 || marker === 0xda) break;
		if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
		if (offset + 2 > bytes.length) return failFormat();
		const segmentLength = u16be(bytes, offset);
		if (segmentLength < 2 || offset + segmentLength > bytes.length)
			return failFormat();
		if (sof.has(marker)) {
			if (segmentLength < 8) return failFormat();
			height = u16be(bytes, offset + 3);
			width = u16be(bytes, offset + 5);
		}
		offset += segmentLength;
	}
	if (width === null || height === null) return failFormat();
	return dimensions(width, height);
}

function skipGifSubBlocks(bytes: Uint8Array, offset: number): number | null {
	let blocks = 0;
	while (offset < bytes.length && blocks++ < 10_000) {
		const length = byte(bytes, offset++);
		if (length === 0) return offset;
		if (offset + length > bytes.length) return null;
		offset += length;
	}
	return null;
}

function inspectGif(bytes: Uint8Array): ImageDimensions {
	const signature = ascii(bytes, 0, 6);
	if (
		bytes.length < 14 ||
		!["GIF87a", "GIF89a"].includes(signature) ||
		byte(bytes, bytes.length - 1) !== 0x3b
	)
		return failFormat();
	const width = u16le(bytes, 6);
	const height = u16le(bytes, 8);
	let hasImage = false;
	let offset = 13;
	const screenPacked = byte(bytes, 10);
	if (screenPacked & 0x80) offset += 3 * 2 ** ((screenPacked & 0x07) + 1);
	while (offset < bytes.length) {
		const introducer = byte(bytes, offset++);
		if (introducer === 0x3b) break;
		if (introducer === 0x21) {
			if (offset >= bytes.length - 1) return failFormat();
			offset += 1; // Extension label; the following data is encoded as size-prefixed sub-blocks.
			const next = skipGifSubBlocks(bytes, offset);
			if (next === null) return failFormat();
			offset = next;
			continue;
		}
		if (introducer !== 0x2c || offset + 9 > bytes.length - 1)
			return failFormat();
		const imagePacked = byte(bytes, offset + 8);
		offset += 9;
		if (imagePacked & 0x80) offset += 3 * 2 ** ((imagePacked & 0x07) + 1);
		if (offset >= bytes.length - 1) return failFormat();
		offset += 1; // LZW minimum code size.
		const next = skipGifSubBlocks(bytes, offset);
		if (next === null) return failFormat();
		offset = next;
		hasImage = true;
	}
	if (offset !== bytes.length || byte(bytes, bytes.length - 1) !== 0x3b)
		return failFormat();
	if (!hasImage) return failFormat();
	return dimensions(width, height);
}

function inspectWebp(bytes: Uint8Array): ImageDimensions {
	if (
		bytes.length < 30 ||
		ascii(bytes, 0, 4) !== "RIFF" ||
		ascii(bytes, 8, 4) !== "WEBP" ||
		u32le(bytes, 4) !== bytes.length - 8
	)
		return failFormat();
	let offset = 12;
	let width: number | null = null;
	let height: number | null = null;
	let chunks = 0;
	while (offset + 8 <= bytes.length && chunks++ < 10_000) {
		const type = ascii(bytes, offset, 4);
		const length = u32le(bytes, offset + 4);
		const data = offset + 8;
		const end = data + length;
		if (end > bytes.length) return failFormat();
		const paddedEnd = end + (length % 2);
		if (
			paddedEnd > bytes.length ||
			(length % 2 === 1 && byte(bytes, end) !== 0)
		)
			return failFormat();
		if (type === "VP8X" && length >= 10) {
			width = 1 + u24le(bytes, data + 4);
			height = 1 + u24le(bytes, data + 7);
		} else if (type === "VP8L" && length >= 5 && byte(bytes, data) === 0x2f) {
			width = 1 + byte(bytes, data + 1) + ((byte(bytes, data + 2) & 0x3f) << 8);
			height =
				1 +
				((byte(bytes, data + 2) >> 6) |
					(byte(bytes, data + 3) << 2) |
					((byte(bytes, data + 4) & 0x0f) << 10));
		} else if (
			type === "VP8 " &&
			length >= 10 &&
			byte(bytes, data + 3) === 0x9d &&
			byte(bytes, data + 4) === 0x01 &&
			byte(bytes, data + 5) === 0x2a
		) {
			width = u16le(bytes, data + 6) & 0x3fff;
			height = u16le(bytes, data + 8) & 0x3fff;
		}
		offset = paddedEnd;
	}
	if (offset !== bytes.length || width === null || height === null)
		return failFormat();
	return dimensions(width, height);
}

type BmffBox = { type: string; start: number; data: number; end: number };
function bmffBoxes(bytes: Uint8Array, start: number, end: number): BmffBox[] {
	const boxes: BmffBox[] = [];
	let offset = start;
	while (offset + 8 <= end && boxes.length < 10_000) {
		let size = u32be(bytes, offset);
		const type = ascii(bytes, offset + 4, 4);
		let header = 8;
		if (size === 1) {
			if (offset + 16 > end) return failFormat();
			const high = u32be(bytes, offset + 8);
			const low = u32be(bytes, offset + 12);
			size = high * 0x100000000 + low;
			header = 16;
		} else if (size === 0) size = end - offset;
		if (!Number.isSafeInteger(size) || size < header || offset + size > end)
			return failFormat();
		boxes.push({
			type,
			start: offset,
			data: offset + header,
			end: offset + size,
		});
		offset += size;
	}
	if (offset !== end) return failFormat();
	return boxes;
}

function inspectAvif(bytes: Uint8Array): ImageDimensions {
	if (bytes.length < 24) return failFormat();
	const boxes = bmffBoxes(bytes, 0, bytes.length);
	const ftyp = boxes.find((box) => box.type === "ftyp");
	const mdat = boxes.some((box) => box.type === "mdat");
	const meta = boxes.find((box) => box.type === "meta");
	if (!ftyp || !mdat || ftyp.end - ftyp.data < 8) return failFormat();
	const brandBytes = bytes.subarray(ftyp.data, ftyp.end);
	let avifBrand =
		ascii(brandBytes, 0, 4) === "avif" || ascii(brandBytes, 0, 4) === "avis";
	for (let offset = 8; offset + 4 <= brandBytes.length; offset += 4) {
		const brand = ascii(brandBytes, offset, 4);
		if (brand === "avif" || brand === "avis") avifBrand = true;
	}
	if (!avifBrand) return failFormat();
	let width: number | null = null;
	let height: number | null = null;
	if (meta && meta.end - meta.data >= 4) {
		const metaChildren = bmffBoxes(bytes, meta.data + 4, meta.end);
		const iprp = metaChildren.find((box) => box.type === "iprp");
		if (iprp) {
			const propertyBoxes = bmffBoxes(bytes, iprp.data, iprp.end);
			const ipco = propertyBoxes.find((box) => box.type === "ipco");
			if (ipco) {
				const properties = bmffBoxes(bytes, ipco.data, ipco.end);
				const ispe = properties.find((box) => box.type === "ispe");
				if (ispe && ispe.end - ispe.data >= 12) {
					width = u32be(bytes, ispe.data + 4);
					height = u32be(bytes, ispe.data + 8);
				}
			}
		}
	}
	return dimensions(width, height);
}

export function inspectMediaImage(
	bytes: Uint8Array,
	expectedContentType: string,
): ImageDimensions {
	if (
		!(bytes instanceof Uint8Array) ||
		bytes.length < 12 ||
		bytes.length > MAX_MEDIA_IMAGE_BYTES
	)
		return failFormat();
	const detected =
		byte(bytes, 0) === 0xff && byte(bytes, 1) === 0xd8
			? "image/jpeg"
			: byte(bytes, 0) === 137 && ascii(bytes, 1, 3) === "PNG"
				? "image/png"
				: ["GIF87a", "GIF89a"].includes(ascii(bytes, 0, 6))
					? "image/gif"
					: ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP"
						? "image/webp"
						: ascii(bytes, 4, 4) === "ftyp"
							? "image/avif"
							: "";
	if (detected !== expectedContentType) return failFormat();
	switch (detected) {
		case "image/jpeg":
			return inspectJpeg(bytes);
		case "image/png":
			return inspectPng(bytes);
		case "image/gif":
			return inspectGif(bytes);
		case "image/webp":
			return inspectWebp(bytes);
		case "image/avif":
			return inspectAvif(bytes);
		default:
			return failFormat();
	}
}

function inspectMp4Container(bytes: Uint8Array): MediaInspection {
	if (bytes.length < 16 || ascii(bytes, 4, 4) !== "ftyp") return failFormat();
	const brands = ascii(bytes, 8, Math.min(64, bytes.length - 8));
	if (!/(isom|iso[256]|mp41|mp42|avc1|mp4)/.test(brands)) return failFormat();
	let durationSeconds: number | null = null;
	for (let offset = 0; offset + 32 <= bytes.length; offset += 1) {
		if (ascii(bytes, offset, 4) !== "mvhd") continue;
		const version = byte(bytes, offset + 4);
		const timescaleOffset = version === 1 ? offset + 20 : offset + 12;
		const durationOffset = version === 1 ? offset + 24 : offset + 16;
		const timescale = u32be(bytes, timescaleOffset);
		const duration = u32be(bytes, durationOffset);
		if (timescale > 0 && duration > 0) durationSeconds = duration / timescale;
		break;
	}
	if (
		durationSeconds !== null &&
		(durationSeconds <= 0 || durationSeconds > MAX_MEDIA_VIDEO_SECONDS)
	)
		throw new MediaValidationError(
			`Videos must be ${MAX_MEDIA_VIDEO_SECONDS} seconds or shorter.`,
		);
	return { widthPx: null, heightPx: null, durationSeconds };
}
function inspectWebmContainer(bytes: Uint8Array): MediaInspection {
	if (
		bytes.length < 4 ||
		byte(bytes, 0) !== 0x1a ||
		byte(bytes, 1) !== 0x45 ||
		byte(bytes, 2) !== 0xdf ||
		byte(bytes, 3) !== 0xa3
	)
		return failFormat();
	return { widthPx: null, heightPx: null, durationSeconds: null };
}
export function inspectMedia(
	bytes: Uint8Array,
	expectedContentType: string,
): MediaInspection {
	if (expectedContentType === "video/mp4") return inspectMp4Container(bytes);
	if (expectedContentType === "video/webm") return inspectWebmContainer(bytes);
	const dimensions = inspectMediaImage(bytes, expectedContentType);
	return { ...dimensions, durationSeconds: null };
}
