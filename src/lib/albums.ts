const ALBUM_HOST = "https://night.jackhogan.me"

type AlbumMetadata = {
	cover?: string
	tracks?: { file: string }[]
}

/** The same manifest the audio server uses to build album downloads. */
export async function getAlbumMetadata(): Promise<
	Record<string, AlbumMetadata>
> {
	try {
		const response = await fetch(`${ALBUM_HOST}/albums.json`, {
			signal: AbortSignal.timeout(8000),
		})
		return response.ok ? await response.json() : {}
	} catch {
		return {}
	}
}

export async function getArchivedAlbum(slug: string, metadata?: AlbumMetadata) {
	try {
		const [lossless, compressed] = await Promise.all(
			[".zip", ".aac.zip"].map(async (extension) => {
				const url = `${ALBUM_HOST}/albums/${slug}${extension}`
				const response = await fetch(url, {
					method: "HEAD",
					cache: "no-store",
					signal: AbortSignal.timeout(8000),
				})
				if (response.status !== 200 && response.status !== 202) return null
				const bytes =
					response.status === 200
						? Number(response.headers.get("content-length"))
						: 0
				const size =
					bytes > 0
						? bytes >= 1024 ** 3
							? `${(bytes / 1024 ** 3).toFixed(1)}GB`
							: `${Math.round(bytes / 1024 ** 2)}MB`
						: ""
				return { url, size }
			}),
		)
		if (!lossless || !compressed) return null
		// Night stores recordings and covers in directories named for the show
		// date. Prefer that calendar day to YouTube's later upload date.
		const paths = [
			metadata?.cover,
			...(metadata?.tracks ?? []).map((track) => track.file),
		]
		const recordedDate =
			paths
				.map((path) => path?.match(/\/(\d{4}-\d{2}-\d{2})\//)?.[1])
				.find(Boolean) ?? ""
		return {
			coverUrl: metadata?.cover
				? `${ALBUM_HOST}/audio/${metadata.cover.split("/").map(encodeURIComponent).join("/")}`
				: null,
			recordedDate,
			losslessUrl: lossless.url,
			losslessSize: lossless.size,
			compressedUrl: compressed.url,
			compressedSize: compressed.size,
		}
	} catch {
		return null
	}
}
