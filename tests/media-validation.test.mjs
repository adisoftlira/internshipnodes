import assert from "node:assert/strict";
import test from "node:test";
import {
	configuredMediaMaxBytes,
	inspectMediaImage,
	MAX_MEDIA_IMAGE_BYTES,
	MAX_MEDIA_IMAGE_PIXELS,
	MediaValidationError,
	validateMediaImageMetadata,
} from "../supabase/functions/app-api/media-validation.ts";

const u32be = (value) =>
	Uint8Array.of(
		(value >>> 24) & 255,
		(value >>> 16) & 255,
		(value >>> 8) & 255,
		value & 255,
	);
const u32le = (value) =>
	Uint8Array.of(
		value & 255,
		(value >>> 8) & 255,
		(value >>> 16) & 255,
		(value >>> 24) & 255,
	);
const ascii = (value) => new TextEncoder().encode(value);
const join = (...parts) => {
	const result = new Uint8Array(
		parts.reduce((length, item) => length + item.length, 0),
	);
	let offset = 0;
	for (const part of parts) {
		result.set(part, offset);
		offset += part.length;
	}
	return result;
};

function pngChunk(type, data) {
	return join(u32be(data.length), ascii(type), data, Uint8Array.of(0, 0, 0, 0));
}
function png(width = 2, height = 3) {
	const ihdr = join(u32be(width), u32be(height), Uint8Array.of(8, 2, 0, 0, 0));
	return join(
		Uint8Array.of(137, 80, 78, 71, 13, 10, 26, 10),
		pngChunk("IHDR", ihdr),
		pngChunk("IDAT", Uint8Array.of(0)),
		pngChunk("IEND", new Uint8Array()),
	);
}
function jpeg(width = 3, height = 2) {
	return Uint8Array.of(
		0xff,
		0xd8,
		0xff,
		0xc0,
		0,
		11,
		8,
		0,
		height,
		0,
		width,
		1,
		1,
		0x11,
		0,
		0xff,
		0xda,
		0,
		2,
		0xff,
		0xd9,
	);
}
function gif(width = 2, height = 2) {
	return join(
		ascii("GIF89a"),
		Uint8Array.of(width, 0, height, 0, 0, 0, 0),
		Uint8Array.of(0x2c, 0, 0, 0, 0, width, 0, height, 0, 0),
		Uint8Array.of(2, 1, 0, 0, 0x3b),
	);
}
function webp(width = 4, height = 5) {
	const image = new Uint8Array(30);
	image.set(ascii("RIFF"), 0);
	image.set(u32le(image.length - 8), 4);
	image.set(ascii("WEBPVP8X"), 8);
	image.set(u32le(10), 16);
	image.set(Uint8Array.of(0, 0, 0, 0, width - 1, 0, 0, height - 1, 0, 0), 20);
	return image;
}
function box(type, payload) {
	return join(u32be(8 + payload.length), ascii(type), payload);
}
function avif(width = 6, height = 7) {
	const ftyp = box("ftyp", join(ascii("avif"), u32be(0), ascii("avif")));
	const mdat = box("mdat", new Uint8Array());
	const ispe = box("ispe", join(u32be(0), u32be(width), u32be(height)));
	const iprp = box("iprp", box("ipco", ispe));
	const meta = box("meta", join(u32be(0), iprp));
	return join(ftyp, mdat, meta);
}

const fixtures = [
	["image/png", png(), { widthPx: 2, heightPx: 3 }],
	["image/jpeg", jpeg(), { widthPx: 3, heightPx: 2 }],
	["image/gif", gif(), { widthPx: 2, heightPx: 2 }],
	["image/webp", webp(), { widthPx: 4, heightPx: 5 }],
	["image/avif", avif(), { widthPx: 6, heightPx: 7 }],
];

test("metadata validation normalizes a safe basename and enforces supported type, matching extension, and bounded size", () => {
	assert.deepEqual(
		validateMediaImageMetadata("C:\\fakepath\\hero.JPG", "image/jpeg", 120),
		{
			fileName: "hero.JPG",
			contentType: "image/jpeg",
			size: 120,
			extension: ".jpg",
		},
	);
	assert.throws(
		() => validateMediaImageMetadata("x.png", "image/jpeg", 5),
		MediaValidationError,
	);
	assert.throws(
		() => validateMediaImageMetadata("x.svg", "image/svg+xml", 5),
		/supported image type/,
	);
	assert.throws(
		() => validateMediaImageMetadata("../", "image/png", 5),
		MediaValidationError,
	);
	assert.throws(
		() =>
			validateMediaImageMetadata(
				"x.png",
				"image/png",
				MAX_MEDIA_IMAGE_BYTES + 1,
			),
		/image must be/,
	);
	assert.throws(
		() => validateMediaImageMetadata("x.png", "image/png", 5, 0),
		/configured image size limit/,
	);
});

test("configured image size is a strict whole-byte value no greater than the platform ceiling", () => {
	assert.equal(configuredMediaMaxBytes(undefined), MAX_MEDIA_IMAGE_BYTES);
	assert.equal(configuredMediaMaxBytes("1024"), 1024);
	for (const value of [
		"0",
		"-1",
		"1.5",
		"NaN",
		String(MAX_MEDIA_IMAGE_BYTES + 1),
	]) {
		assert.throws(() => configuredMediaMaxBytes(value), MediaValidationError);
	}
});

test("valid supported image structures yield pixel dimensions from their bytes", () => {
	for (const [mime, bytes, expected] of fixtures)
		assert.deepEqual(
			inspectMediaImage(bytes, mime),
			expected,
			`${mime} dimensions`,
		);
});

test("byte signatures, format agreement, structure, terminators, and pixel ceilings reject invalid uploads", () => {
	assert.throws(
		() => inspectMediaImage(png(), "image/jpeg"),
		/supported, valid image/,
	);
	assert.throws(
		() =>
			inspectMediaImage(
				Uint8Array.of(0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11),
				"image/png",
			),
		/supported, valid image/,
	);
	assert.throws(
		() => inspectMediaImage(gif().slice(0, -1), "image/gif"),
		/supported, valid image/,
	);
	assert.throws(
		() => inspectMediaImage(png(7000, 7000), "image/png"),
		/dimensions exceed/,
	);
	assert.ok(7000 * 7000 > MAX_MEDIA_IMAGE_PIXELS);
	assert.throws(
		() => inspectMediaImage(png(), "image/svg+xml"),
		/supported, valid image/,
	);
});

test("short video metadata accepts MP4 and WebM but rejects mismatched extensions and invalid containers", async () => {
	const { validateMediaMetadata, inspectMedia } = await import(
		"../supabase/functions/app-api/media-validation.ts"
	);
	assert.equal(
		validateMediaMetadata("clip.mp4", "video/mp4", 1024).contentType,
		"video/mp4",
	);
	assert.equal(
		validateMediaMetadata("clip.webm", "video/webm", 1024).extension,
		".webm",
	);
	assert.throws(
		() => validateMediaMetadata("clip.jpg", "video/mp4", 1024),
		MediaValidationError,
	);
	const mp4 = new Uint8Array(24);
	mp4.set(ascii("....ftypisom\0\0\0\0"), 0);
	assert.equal(inspectMedia(mp4, "video/mp4").durationSeconds, null);
	assert.throws(
		() => inspectMedia(Uint8Array.of(0, 1, 2, 3), "video/webm"),
		MediaValidationError,
	);
});
