import { getAlbumMetadata, getArchivedAlbum } from "./albums"

const YOUTUBE_API_KEY = import.meta.env.YOUTUBE_API_KEY
const YOUTUBE_CHANNEL_ID = import.meta.env.YOUTUBE_CHANNEL_ID

export async function getShowVideo(
	windowStart: number,
	windowEnd: number,
	now = Date.now(),
): Promise<{ videoId: string } | null> {
	if (now < windowStart || now >= windowEnd) return null
	if (!YOUTUBE_API_KEY || !YOUTUBE_CHANNEL_ID) return null
	try {
		for (const eventType of ["live", "completed"] as const) {
			const url = new URL("https://www.googleapis.com/youtube/v3/search")
			url.searchParams.set("part", "snippet")
			url.searchParams.set("channelId", YOUTUBE_CHANNEL_ID)
			url.searchParams.set("eventType", eventType)
			url.searchParams.set("type", "video")
			url.searchParams.set("order", "date")
			url.searchParams.set("maxResults", eventType === "live" ? "1" : "10")
			url.searchParams.set("key", YOUTUBE_API_KEY)
			const res = await fetch(url)
			if (!res.ok) return null
			const data = (await res.json()) as {
				items?: { id?: { videoId?: string } }[]
			}
			const videoIds = (data.items ?? [])
				.map(({ id }) => id?.videoId)
				.filter((id): id is string => Boolean(id))
			if (eventType === "live") {
				if (videoIds[0]) return { videoId: videoIds[0] }
				continue
			}
			if (!videoIds.length) return null

			// Recordings can be published long before the show is scheduled.
			// Match the actual broadcast start, not the video's publication date.
			const videosUrl = new URL("https://www.googleapis.com/youtube/v3/videos")
			videosUrl.searchParams.set("part", "liveStreamingDetails")
			videosUrl.searchParams.set("id", videoIds.join(","))
			videosUrl.searchParams.set("key", YOUTUBE_API_KEY)
			const videosRes = await fetch(videosUrl)
			if (!videosRes.ok) return null
			const videos = (await videosRes.json()) as {
				items?: {
					id: string
					liveStreamingDetails?: { actualStartTime?: string }
				}[]
			}
			const recording = (videos.items ?? [])
				.map(({ id, liveStreamingDetails }) => ({
					videoId: id,
					startedAt: Date.parse(liveStreamingDetails?.actualStartTime ?? ""),
				}))
				.filter(({ startedAt }) => startedAt >= windowStart && startedAt <= now)
				.sort((left, right) => right.startedAt - left.startedAt)[0]
			if (recording) return { videoId: recording.videoId }
		}
		return null
	} catch {
		return null
	}
}

type Thumbnails = Partial<
	Record<"default" | "medium" | "high" | "standard" | "maxres", { url: string }>
>

type PlaylistItem = {
	snippet: { title: string; thumbnails?: Thumbnails }
	contentDetails?: { videoId?: string; videoPublishedAt?: string }
}

export type ArchivedPerformance = {
	videoId: string
	title: string
	watchUrl: string
	thumbnailUrl: string | null
	duration: string
}

export type ArchivedShow = {
	title: string
	number: string
	playlistId: string
	watchUrl: string
	compressedUrl: string
	compressedSize: string
	losslessUrl: string
	losslessSize: string
	coverUrl: string | null
	date: string
	performances: ArchivedPerformance[]
}

async function youtubeRequest<T>(
	resource: string,
	params: Record<string, string>,
): Promise<T> {
	const url = new URL(`https://www.googleapis.com/youtube/v3/${resource}`)
	url.search = new URLSearchParams({
		...params,
		key: YOUTUBE_API_KEY,
	}).toString()
	const response = await fetch(url, { signal: AbortSignal.timeout(8000) })
	if (!response.ok) throw new Error(`YouTube ${resource}: ${response.status}`)
	return response.json()
}

async function youtubePages<T>(
	resource: string,
	params: Record<string, string>,
): Promise<T[]> {
	const items: T[] = []
	let pageToken = ""
	do {
		const page = await youtubeRequest<{ items?: T[]; nextPageToken?: string }>(
			resource,
			{
				...params,
				maxResults: "50",
				...(pageToken && { pageToken }),
			},
		)
		items.push(...(page.items ?? []))
		pageToken = page.nextPageToken ?? ""
	} while (pageToken)
	return items
}

function thumbnail(thumbnails?: Thumbnails): string | null {
	return (
		thumbnails?.medium?.url ??
		thumbnails?.high?.url ??
		thumbnails?.default?.url ??
		null
	)
}

/** YouTube durations use ISO 8601, including days on long recordings. */
function formatDuration(duration: string): string {
	const match = duration.match(
		/^P(?:(\d+)D)?T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/,
	)
	if (!match) return ""
	const hours = Number(match[1] ?? 0) * 24 + Number(match[2] ?? 0)
	const minutes = Number(match[3] ?? 0)
	const seconds = Math.floor(Number(match[4] ?? 0))
		.toString()
		.padStart(2, "0")
	return hours
		? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
		: `${minutes}:${seconds}`
}

/** Keep the artist's spelling and remove either of the channel's title formats. */
function performanceTitle(title: string, showTitle: string): string | null {
	const escaped = showTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
	const artist = title
		.replace(new RegExp(`^${escaped}\\s*[:|–—-]\\s*`, "i"), "")
		.replace(new RegExp(`\\s+(?:at|@)\\s+${escaped}$`, "i"), "")
		.trim()
	// Playlists also contain full broadcasts; only individual sets belong here.
	return artist && artist.toLowerCase() !== showTitle.toLowerCase()
		? artist
		: null
}

async function getPlaylistPerformances(playlistId: string, showTitle: string) {
	try {
		const items = await youtubePages<PlaylistItem>("playlistItems", {
			part: "snippet,contentDetails",
			playlistId,
		})
		const candidates = items.flatMap(({ snippet, contentDetails }) => {
			const title = performanceTitle(snippet.title, showTitle)
			const videoId = contentDetails?.videoId
			if (
				!title ||
				!videoId ||
				/^(private|deleted) video$/i.test(snippet.title)
			)
				return []
			return [
				{
					videoId,
					title,
					watchUrl: `https://www.youtube.com/watch?v=${videoId}&list=${playlistId}`,
					thumbnailUrl: thumbnail(snippet.thumbnails),
					duration: "",
				},
			]
		})
		const durations = new Map<string, string>()
		await Promise.all(
			Array.from(
				{ length: Math.ceil(candidates.length / 50) },
				async (_, batch) => {
					try {
						const data = await youtubeRequest<{
							items?: { id: string; contentDetails?: { duration?: string } }[]
						}>("videos", {
							part: "contentDetails",
							id: candidates
								.slice(batch * 50, (batch + 1) * 50)
								.map((item) => item.videoId)
								.join(","),
						})
						for (const video of data.items ?? []) {
							durations.set(
								video.id,
								formatDuration(video.contentDetails?.duration ?? ""),
							)
						}
					} catch {
						// A failed duration lookup should not hide playable sets.
					}
				},
			),
		)
		return {
			performances: candidates.map((item) => ({
				...item,
				duration: durations.get(item.videoId) ?? "",
			})),
			publishedAt: items[0]?.contentDetails?.videoPublishedAt ?? "",
		}
	} catch {
		return { performances: [], publishedAt: "" }
	}
}

let archivedShows: { shows: ArchivedShow[]; fetchedAt: number } | undefined

export async function getArchivedShows(): Promise<ArchivedShow[]> {
	// Match the archive's ISR window and retain the last successful response
	// when either upstream is temporarily unavailable.
	if (archivedShows && Date.now() - archivedShows.fetchedAt < 30 * 60 * 1000) {
		return archivedShows.shows
	}
	const shows = await fetchArchivedShows()
	if (
		shows.length &&
		shows.every((show) => show.coverUrl && show.performances.length)
	) {
		archivedShows = { shows, fetchedAt: Date.now() }
	}
	return archivedShows?.shows ?? shows
}

async function fetchArchivedShows(): Promise<ArchivedShow[]> {
	if (!YOUTUBE_API_KEY || !YOUTUBE_CHANNEL_ID) return []

	try {
		const [playlists, metadata] = await Promise.all([
			youtubePages<{ id: string; snippet: { title: string } }>("playlists", {
				part: "snippet",
				channelId: YOUTUBE_CHANNEL_ID,
			}),
			getAlbumMetadata(),
		])
		const candidates = await Promise.all(
			playlists
				.filter(({ snippet }) =>
					snippet.title.toUpperCase().startsWith("GREEN LIGHT"),
				)
				.map(async ({ id, snippet }) => {
					const number =
						snippet.title
							.match(/GREEN LIGHT[^0-9]*(\d+)/i)?.[1]
							?.padStart(3, "0") ?? ""
					const slug = snippet.title.toLowerCase().trim().replace(/\s+/g, "-")
					const [album, playlist] = await Promise.all([
						getArchivedAlbum(slug, metadata[slug]),
						getPlaylistPerformances(id, snippet.title),
					])
					if (!album) return null
					// Preserve the existing upload-date fallback if the audio
					// manifest is temporarily unavailable.
					const date = album.recordedDate
						? new Date(`${album.recordedDate}T00:00:00Z`)
						: playlist.publishedAt
							? new Date(Date.parse(playlist.publishedAt) - 86400000)
							: null
					return {
						title: snippet.title,
						number,
						playlistId: id,
						watchUrl: `https://www.youtube.com/playlist?list=${id}`,
						...album,
						date:
							date?.toLocaleDateString("en-US", {
								month: "short",
								day: "numeric",
								year: "numeric",
								timeZone: "UTC",
							}) ?? "",
						performances: playlist.performances,
					}
				}),
		)
		return candidates
			.filter((show) => show !== null)
			.sort((left, right) => Number(right.number) - Number(left.number))
	} catch {
		return []
	}
}
