import { notFound } from "next/navigation";
import { getAllArticles } from "@/lib/articles";
import { getMapLocations, getMapViewConfig, MAP_CATEGORIES, type UfoLocation } from "@/lib/maps";
import { MapExplorer } from "@/components/globe/map-explorer";

// Every map is prerendered at build time: map data only changes on deploy.
export const dynamicParams = false;

export function generateStaticParams() {
  return MAP_CATEGORIES.map((c) => ({ mapId: c.id }));
}

interface MapPageProps {
  params: Promise<{ mapId: string }>;
}

export async function generateMetadata({ params }: MapPageProps) {
  const { mapId } = await params;
  const category = MAP_CATEGORIES.find((c) => c.id === mapId);

  if (!category) {
    return { title: "Map Not Found" };
  }

  return {
    title: `${category.name} - Historical Parallax`,
    description: category.description,
  };
}

/** Dates in the articles run from "-0551-09-28" to "1989" to "Unknown". */
function displayYear(date: string | undefined): { label?: string; sort: number } {
  const match = date?.match(/^(-?)(\d{1,4})/);
  if (!match) return { sort: Number.POSITIVE_INFINITY };
  const year = Number(match[2]);
  return match[1]
    ? { label: `${year} BCE`, sort: -year }
    : { label: String(year), sort: year };
}

function initialViewFor(mapId: string, locations: UfoLocation[]) {
  const custom = getMapViewConfig(mapId);
  if (custom) return custom;
  if (locations.length === 0) return { center: [0, 15] as [number, number], zoom: 1 };

  const lons = locations.map((l) => l.coordinates[0]);
  const lats = locations.map((l) => l.coordinates[1]);
  const spanLon = Math.max(...lons) - Math.min(...lons);
  const spanLat = Math.max(...lats) - Math.min(...lats);
  const maxDiff = Math.max(spanLon, spanLat);
  const zoom = maxDiff < 20 ? 4 : maxDiff < 60 ? 2.4 : maxDiff < 120 ? 1.5 : 1;
  return {
    center: [(Math.min(...lons) + Math.max(...lons)) / 2, (Math.min(...lats) + Math.max(...lats)) / 2] as [number, number],
    zoom,
  };
}

export default async function MapPage({ params }: MapPageProps) {
  const { mapId } = await params;
  const category = MAP_CATEGORIES.find((c) => c.id === mapId);

  if (!category) {
    notFound();
  }

  const articles = getAllArticles();
  const locations = getMapLocations(mapId, articles);

  const dated = locations
    .map((loc) => {
      const article = articles.find((a) => a.id === loc.id);
      const { label, sort } = displayYear(article?.date || article?.birth);
      return { ...loc, year: label, sort };
    })
    .sort((a, b) => a.sort - b.sort)
    .map(({ sort: _sort, ...loc }) => loc);

  return (
    <div className="w-full">
      <div className="mb-5 flex flex-wrap items-end justify-between gap-x-8 gap-y-2">
        <h1 className="font-serif text-4xl font-normal leading-none tracking-[-0.02em] md:text-5xl">{category.name}</h1>
        <p className="max-w-xl text-sm text-muted-foreground">
          {category.description} <span className="font-mono text-xs">{locations.length} locations.</span>
        </p>
      </div>
      <MapExplorer
        locations={dated}
        initialView={initialViewFor(mapId, locations)}
        timelineTitle="Timeline"
        timelineHint="Oldest first. Pick one to fly there."
      />
    </div>
  );
}
