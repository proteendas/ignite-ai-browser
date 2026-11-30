import { useEffect, useState } from 'react';
import { faviconUrl, hostOf, searchImages, searchVideos, youtubeSearchUrl } from '@/lib/websearch';
import type { MediaImage, MediaVideo, Source } from '@/shared/types';
import { Icon } from '@/ui/icons';

type Media<T> = { query: string; items: T[]; loading: boolean };

function useMedia<T>(kind: 'images' | 'videos', query: string, sources: Source[]): Media<T> {
  const [state, setState] = useState<Media<T>>({ query: '', items: [], loading: false });
  useEffect(() => {
    if (!query || state.query === query) return;
    const controller = new AbortController();
    setState({ query, items: [], loading: true });
    const run = kind === 'images' ? searchImages : searchVideos;
    void (run(query, sources, controller.signal) as Promise<T[]>)
      .then((items) => setState({ query, items, loading: false }))
      .catch(() => setState({ query, items: [], loading: false }));
    return () => controller.abort();
    // Re-fetch only when the question changes.
  }, [query]);
  return state;
}

function Empty({ icon, title, body, action }: { icon: string; title: string; body: string; action?: { label: string; href: string } }) {
  return (
    <div className="flex flex-col items-center py-20 text-center">
      <span className="inline-flex h-11 w-11 items-center justify-center rounded-2xl bg-content/[0.06] text-[20px] text-content-muted">
        <Icon name={icon} />
      </span>
      <div className="mt-4 text-[14px] font-medium text-content">{title}</div>
      <p className="mt-1 max-w-sm text-[13px] text-content-muted">{body}</p>
      {action && (
        <a href={action.href} target="_blank" rel="noopener noreferrer" className="press focus-ignite glass-chip mt-4 inline-flex h-8 items-center gap-1.5 rounded-lg px-3 text-[12.5px] text-content">
          {action.label} <Icon name="box-arrow-up-right" />
        </a>
      )}
    </div>
  );
}

function Skeleton({ className }: { className: string }) {
  return <div className={`animate-pulse rounded-xl bg-content/[0.06] ${className}`} />;
}

export function ImagesTab({ query, sources }: { query: string; sources: Source[] }) {
  const { items, loading } = useMedia<MediaImage>('images', query, sources);
  if (loading) {
    return (
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
        {Array.from({ length: 9 }, (_, i) => (
          <Skeleton key={i} className="aspect-[4/3]" />
        ))}
      </div>
    );
  }
  if (!items.length) {
    return <Empty icon="image" title="No images found" body="Try a more visual question, or add a Brave Search API key in Settings → Search for image results." />;
  }
  return (
    <div className="columns-2 gap-2 sm:columns-3">
      {items.map((img) => (
        <a
          key={img.src}
          href={img.pageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="focus-ignite group relative mb-2 block break-inside-avoid overflow-hidden rounded-xl bg-content/[0.05]"
          title={img.title}
        >
          <img src={img.thumbnail} alt={img.title} loading="lazy" className="w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" onError={(e) => (e.currentTarget.closest('a')!.style.display = 'none')} />
          <span className="absolute inset-x-0 bottom-0 flex items-center gap-1.5 bg-gradient-to-t from-black/70 to-transparent px-2.5 pb-2 pt-6 text-[11.5px] text-white opacity-0 transition-opacity group-hover:opacity-100">
            <img src={faviconUrl(img.pageUrl, 16)} alt="" className="h-3.5 w-3.5 rounded-sm" />
            <span className="truncate">{hostOf(img.pageUrl)}</span>
          </span>
        </a>
      ))}
    </div>
  );
}

export function VideosTab({ query, sources }: { query: string; sources: Source[] }) {
  const { items, loading } = useMedia<MediaVideo>('videos', query, sources);
  if (loading) {
    return (
      <div className="grid gap-3 sm:grid-cols-2">
        {Array.from({ length: 4 }, (_, i) => (
          <Skeleton key={i} className="aspect-video" />
        ))}
      </div>
    );
  }
  if (!items.length) {
    return (
      <Empty
        icon="video"
        title="No videos in these results"
        body="Videos appear when sources include them, or with a Brave Search API key in Settings → Search."
        action={{ label: 'Search on YouTube', href: youtubeSearchUrl(query) }}
      />
    );
  }
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {items.map((v) => (
        <a key={v.url} href={v.url} target="_blank" rel="noopener noreferrer" className="focus-ignite group block">
          <div className="relative aspect-video overflow-hidden rounded-xl bg-content/[0.06]">
            {v.thumbnail && <img src={v.thumbnail} alt="" loading="lazy" className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]" />}
            <span className="absolute inset-0 flex items-center justify-center">
              <span className="glass inline-flex h-11 w-11 items-center justify-center rounded-full text-[16px] text-content">
                <Icon name="play-fill" />
              </span>
            </span>
            {v.duration && <span className="absolute bottom-2 right-2 rounded-md bg-black/70 px-1.5 py-0.5 text-[11px] font-medium text-white">{v.duration}</span>}
          </div>
          <div className="mt-2 line-clamp-2 text-[13.5px] font-medium leading-snug text-content group-hover:underline group-hover:decoration-content/30">{v.title}</div>
          {v.publisher && <div className="mt-0.5 text-[12px] text-content-muted">{v.publisher}</div>}
        </a>
      ))}
    </div>
  );
}
