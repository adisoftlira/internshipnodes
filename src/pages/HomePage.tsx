import {
	ArrowRight,
	ArrowUpRight,
	Building2,
	Clock,
	Landmark,
	MapPin,
	Search,
} from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import hero480 from "../assets/home/hero-intern-480.webp";
import hero960 from "../assets/home/hero-intern-960.webp";
import hero1248 from "../assets/home/hero-intern-1248.webp";
import collaboration480 from "../assets/home/students-collaboration-480.webp";
import collaboration960 from "../assets/home/students-collaboration-960.webp";
import collaboration1440 from "../assets/home/students-collaboration-1440.webp";
import workplace480 from "../assets/home/workplace-learning-480.webp";
import workplace960 from "../assets/home/workplace-learning-960.webp";
import workplace1440 from "../assets/home/workplace-learning-1440.webp";
import { AuthLink } from "../components/AuthLink";
import { EditorialImageCarousel } from "../components/EditorialImageCarousel";
import { PartnerMarquee } from "../components/home/PartnerMarquee";
import {
	OrgMark,
	VerifiedBadge as SharedVerifiedBadge,
} from "../components/shared/marks";
import { Link } from "../components/shared/nav";
import { useToast } from "../components/ui";
import { Button, buttonVariants } from "../components/ui/button";
import { usePublicImageMedia, WebsiteImage } from "../components/WebsiteImage";
import { useAuth } from "../lib/AuthContext";
import { callApi } from "../lib/api";
import { formatCalendarDate } from "../lib/calendarDate";
import { useSitePage } from "../lib/siteContent";
import { isSiteFeatureEnabled } from "../lib/siteSettings";
import { usePublishedRecords } from "../lib/usePublishedRecords";
import { usePublishedSiteSettings } from "../lib/usePublishedSiteSettings";
import { cn } from "../lib/utils";

type Listing = {
	id: string;
	organizationVerified?: boolean;
	title?: string;
	role: string;
	host: string;
	town: string;
	district?: string;
	region: string;
	institution?: string;
	discipline?: string;
	slots: number;
	applicationDeadline?: string;
	publishedAt?: string;
	summary?: string;
	description?: string;
	mode?: string;
	weeks?: number | string;
	durationWeeks?: number | null;
	years?: string;
	stipend?: string;
	stipendDisplay?: string;
};

// No sample listings are used as a backend fallback. Real loading and empty
// states remain visible if published opportunities cannot be fetched.
const emptyListings: Listing[] = [];
const heroSrcSet = `${hero480} 480w, ${hero960} 960w, ${hero1248} 1248w`;
// The redesigned hero uses its own media key so legacy `home.hero` artwork
// managed for the previous layout cannot override the new photographic hero.
const heroMediaKey = "home.hero.redesign";
const collaborationSrcSet = `${collaboration480} 480w, ${collaboration960} 960w, ${collaboration1440} 1440w`;
const workplaceSrcSet = `${workplace480} 480w, ${workplace960} 960w, ${workplace1440} 1440w`;
const selectClass =
	"h-11 min-w-0 w-full appearance-none rounded-md border-0 bg-transparent px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const filterSelectClass =
	"h-10 w-full appearance-none rounded-md border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

function VerifiedBadge({ verified }: { verified?: boolean }) {
	return verified ? <SharedVerifiedBadge kind="organisation" /> : null;
}

function organisationInitials(name: string) {
	return (
		name
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((word) => word[0]?.toUpperCase())
			.join("") || "IN"
	);
}

function daysLeft(value?: string) {
	if (!value) return null;
	const date = new Date(
		/^\d{4}-\d{2}-\d{2}$/.test(value) ? `${value}T00:00:00Z` : value,
	);
	if (Number.isNaN(date.getTime())) return null;
	const now = new Date();
	const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
	return Math.ceil((date.getTime() - today) / 86_400_000);
}

function SectionHeading({
	eyebrow,
	title,
	href,
	linkLabel,
}: {
	eyebrow: string;
	title: string;
	href?: string;
	linkLabel?: string;
}) {
	return (
		<div className="flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
			<div className="flex max-w-2xl flex-col gap-3">
				<p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
					{eyebrow}
				</p>
				<h2 className="text-3xl font-semibold md:text-4xl">{title}</h2>
			</div>
			{href && linkLabel && (
				<Link
					href={href}
					className={cn(
						buttonVariants({ variant: "outline", size: "lg" }),
						"w-fit",
					)}
				>
					{linkLabel}
					<ArrowRight data-icon="inline-end" aria-hidden />
				</Link>
			)}
		</div>
	);
}

const journeySteps = [
	{
		title: "Organisation requests",
		detail: "A host describes the role, supervisor, dates and stipend.",
	},
	{
		title: "InternshipNode reviews",
		detail:
			"We check the organisation, the supervisor and that the role is real work.",
	},
	{
		title: "Placement goes live",
		detail: "Students in eligible programmes and years can see and apply.",
	},
	{
		title: "Host shortlists",
		detail: "Profiles and CVs are shared only when a student applies.",
	},
	{
		title: "Institution confirms",
		detail: "The placement office approves the attachment and tracks logbooks.",
	},
];

export function HomePage() {
	const { user, profile } = useAuth();
	const { settings } = usePublishedSiteSettings();
	const home = settings.home;
	const {
		records: published,
		loading,
		error,
		reload,
	} = usePublishedRecords<Listing>("internships", emptyListings);
	const { page } = useSitePage("home");
	const showAnnouncements = isSiteFeatureEnabled(settings, "homeAnnouncements");
	const showNewsletter = isSiteFeatureEnabled(settings, "newsletterSignup");
	const imageMedia = usePublicImageMedia([heroMediaKey]);
	const imageAssignment = imageMedia.images[heroMediaKey];
	const heroGallery = useMemo(() => {
		const collection = imageMedia.collections[heroMediaKey];
		const fallback = {
			key: "hero",
			fallbackLabel:
				"An engineering intern reviews drawings with her supervisor at a Kampala office",
			fallbackAltText:
				"An engineering intern reviews drawings with her supervisor at a Kampala office",
			fallbackSrc: hero480,
			fallbackSrcSet: heroSrcSet,
			sizes: "(max-width: 1024px) 100vw, 45vw",
			caption: "Supervised learning, grounded in real work",
		};
		const items = collection?.items?.length
			? collection.items.map((assignment, index) => ({
					...fallback,
					key: `${heroMediaKey}-${index}`,
					assignment,
				}))
			: [{ ...fallback, assignment: imageAssignment }];
		return {
			items,
			rotationEnabled: collection?.autoRotate ?? false,
			rotationIntervalMs: collection?.rotationIntervalMs ?? 4500,
		};
	}, [imageAssignment, imageMedia.collections]);
	const [email, setEmail] = useState("");
	const [subscriberName, setSubscriberName] = useState("");
	const [query, setQuery] = useState("");
	const [regionFilter, setRegionFilter] = useState("");
	const [disciplineFilter, setDisciplineFilter] = useState("");
	const [view, setView] = useState<"latest" | "closing">("closing");
	const [submitting, setSubmitting] = useState(false);
	const [subscriptionMessage, setSubscriptionMessage] = useState("");
	const toast = useToast();

	const regions = useMemo(
		() =>
			[...new Set(published.map((item) => item.region).filter(Boolean))].sort(),
		[published],
	);
	const disciplines = useMemo(
		() =>
			[
				...new Set(published.map((item) => item.discipline).filter(Boolean)),
			].sort(),
		[published],
	);
	const filtered = useMemo(() => {
		const term = query.trim().toLocaleLowerCase();
		return published.filter((item) => {
			const haystack =
				`${item.title || item.role} ${item.host} ${item.town} ${item.district || ""} ${item.institution || ""} ${item.discipline || ""}`.toLocaleLowerCase();
			return (
				(!term || haystack.includes(term)) &&
				(!regionFilter || item.region === regionFilter) &&
				(!disciplineFilter || item.discipline === disciplineFilter)
			);
		});
	}, [published, query, regionFilter, disciplineFilter]);
	const latest = [...filtered].sort((a, b) =>
		String(b.publishedAt || "").localeCompare(String(a.publishedAt || "")),
	);
	const closing = [...filtered]
		.filter((item) => item.applicationDeadline)
		.sort((a, b) =>
			String(a.applicationDeadline).localeCompare(
				String(b.applicationDeadline),
			),
		);
	const visiblePlacements = (view === "closing" ? closing : latest).slice(0, 4);
	const featuredPlacements = useMemo(
		() =>
			[...published]
				.sort((a, b) => {
					const first = a.applicationDeadline || "9999-12-31";
					const second = b.applicationDeadline || "9999-12-31";
					return first.localeCompare(second);
				})
				.slice(0, 2),
		[published],
	);
	const formatDate = (value?: string) =>
		formatCalendarDate(value, "en-UG", "medium") || "Deadline not specified";
	const activeStudent =
		profile?.role === "student" && profile.status === "active";
	const activeHost =
		profile?.role === "hostSupervisor" &&
		profile.status === "active" &&
		Boolean(profile.organizationId);
	const activeInstitution =
		(profile?.role === "universityCoordinator" ||
			profile?.role === "institutionAdmin") &&
		profile.status === "active" &&
		Boolean(profile.institutionId);
	const studentHref = activeStudent
		? "/dashboard"
		: !user
			? "/signup?role=student&modal=1"
			: "/internships";
	const hostHref = activeHost
		? "/organization"
		: !user
			? "/signup?role=hostSupervisor&modal=1"
			: "/resources#connect-heading";
	const institutionHref = activeInstitution
		? profile?.role === "institutionAdmin"
			? "/institution-admin"
			: "/coordinator"
		: !user
			? "/signup?role=universityCoordinator&modal=1"
			: "/resources#connect-heading";
	const studentAction = activeStudent
		? "Open student workspace"
		: !user
			? "Create a student account"
			: "Find placements";
	const hostAction = activeHost
		? "Open host workspace"
		: !user
			? "Register as a host"
			: "Discuss hosting";
	const institutionAction = activeInstitution
		? "Open institution workspace"
		: !user
			? "Register an institution"
			: "Discuss a partnership";
	const cvHref = activeStudent
		? "/cv"
		: !user
			? "/signup?role=student&modal=1"
			: "/resources#career-support";
	const hasFilters = Boolean(query || regionFilter || disciplineFilter);

	async function subscribe(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setSubmitting(true);
		setSubscriptionMessage("");
		try {
			await callApi("subscribeWeeklyPlacementEmail", {
				email,
				name: subscriberName,
			});
			setSubscriptionMessage(
				"Check your inbox for a confirmation link. Newsletter delivery starts only after you confirm.",
			);
			setEmail("");
			setSubscriberName("");
			toast("Check your inbox to confirm your subscription.");
		} catch (cause) {
			setSubscriptionMessage(
				cause instanceof Error
					? cause.message
					: "We could not record this request.",
			);
		} finally {
			setSubmitting(false);
		}
	}

	const clearFilters = () => {
		setQuery("");
		setRegionFilter("");
		setDisciplineFilter("");
	};

	return (
		<div className="home-redesign w-full">
			{showAnnouncements && page.announcement && (
				<aside
					className="mx-auto mb-2 max-w-7xl px-4 pt-6 md:px-6"
					aria-label="Announcement"
				>
					<p className="rounded-xl border bg-card p-4 text-sm leading-relaxed">
						{page.announcement}
					</p>
				</aside>
			)}

			<section
				className="editorial-hero editorial-hero--backdrop relative isolate w-full overflow-hidden"
				aria-labelledby="home-title"
			>
				<div className="editorial-hero__content pointer-events-none relative z-10 mx-auto grid min-h-[40rem] w-full max-w-7xl items-center px-4 pb-44 pt-12 md:min-h-[42rem] md:px-6 md:pb-48 lg:pt-16">
					<div className="editorial-hero__copy pointer-events-auto flex min-w-0 max-w-3xl flex-col gap-8 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-2 motion-safe:duration-700">
					<div className="flex flex-col gap-5">
						<p className="flex w-fit items-center gap-2 rounded-full border bg-card px-3 py-1 text-xs text-muted-foreground">
							<span
								className="size-1.5 rounded-full bg-highlight"
								aria-hidden
							/>
							{page.eyebrow ||
								"Placements, industrial training and career support"}
						</p>
							<h1
								id="home-title"
								className="text-4xl font-semibold leading-[1.05] text-white md:text-6xl"
						>
							{page.title}
						</h1>
							<p className="max-w-xl text-lg leading-relaxed text-white/85 text-pretty">
							{page.description}
						</p>
					</div>

					<form
							className="flex min-w-0 flex-col gap-2 rounded-xl border bg-card p-2 shadow-sm sm:flex-row sm:items-center"
						onSubmit={(event) => {
							event.preventDefault();
							setView("latest");
							document
								.getElementById("live-placements")
								?.scrollIntoView({ behavior: "smooth" });
						}}
					>
						<label className="flex flex-1 items-center gap-2 px-3">
							<Search
								className="size-4 shrink-0 text-muted-foreground"
								aria-hidden
							/>
							<span className="sr-only">Search placements</span>
							<input
								name="q"
								aria-label="Search placements"
								value={query}
								onChange={(event) => setQuery(event.target.value)}
								placeholder="Role, skill or organisation"
								className="h-11 w-full min-w-0 bg-transparent text-sm outline-none placeholder:text-muted-foreground"
							/>
						</label>
						<div className="flex gap-2 border-t pt-2 sm:border-l sm:border-t-0 sm:pl-2 sm:pt-0">
							<label className="min-w-0 flex-1">
								<span className="sr-only">Discipline</span>
								<select
									name="discipline"
									value={disciplineFilter}
									onChange={(event) => setDisciplineFilter(event.target.value)}
									className={selectClass}
								>
									<option value="">Any field</option>
									{disciplines.map((item) => (
										<option key={item} value={item}>
											{item}
										</option>
									))}
								</select>
							</label>
							<label className="min-w-0 flex-1">
								<span className="sr-only">Region</span>
								<select
									name="region"
									value={regionFilter}
									onChange={(event) => setRegionFilter(event.target.value)}
									className={selectClass}
								>
									<option value="">Anywhere</option>
									{regions.map((item) => (
										<option key={item} value={item}>
											{item}
										</option>
									))}
								</select>
							</label>
						</div>
						<Button type="submit" size="lg" className="h-11 px-5">
							Search
						</Button>
					</form>

					<div className="flex flex-wrap items-center gap-x-6 gap-y-3 text-sm">
						<AuthLink
							to={hostHref}
							className="group flex items-center gap-1.5 font-medium text-white"
						>
							Hosting interns? Request a placement
							<ArrowRight
								className="size-4 transition-transform group-hover:translate-x-0.5"
								aria-hidden
							/>
						</AuthLink>
						<AuthLink
							to={cvHref}
							className="text-white/80 underline-offset-4 hover:text-white hover:underline"
						>
							Build your CV first
						</AuthLink>
						<Link
							href={home.primaryCtaHref}
							className="text-white/80 underline-offset-4 hover:text-white hover:underline"
						>
							{home.primaryCtaLabel}
						</Link>
						<Link
							href={home.secondaryCtaHref}
							className="text-white/80 underline-offset-4 hover:text-white hover:underline"
						>
							{home.secondaryCtaLabel}
						</Link>
					</div>
				</div>
				</div>

				<div className="home-hero-photo absolute inset-0 z-0 w-full">
					<div className="relative size-full min-h-full overflow-hidden">
						<EditorialImageCarousel
							{...heroGallery}
							layout="hero"
							label="An intern and supervisor reviewing drawings together"
						/>
						<div className="home-hero-scrim pointer-events-none absolute inset-0 z-[2]" aria-hidden="true" />
					</div>
					{!loading && !error && featuredPlacements.length > 0 && (
						<div className="home-hero-tickets pointer-events-auto absolute -bottom-6 left-4 right-4 z-20 flex flex-col gap-2 sm:left-auto sm:right-6 sm:w-80 lg:-left-10 lg:right-auto">
							{featuredPlacements.map((item) => {
								const remaining = daysLeft(item.applicationDeadline);
								return (
									<Link
										key={item.id}
										href={`/internships/${item.id}`}
										className="flex items-center gap-3 rounded-lg border bg-card/95 p-3 shadow-lg backdrop-blur transition-transform hover:-translate-y-0.5 motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-bottom-3 motion-safe:fill-mode-both motion-safe:duration-500"
									>
										<OrgMark
											initials={organisationInitials(item.host)}
											className="size-9 text-xs"
										/>
										<span className="flex min-w-0 flex-1 flex-col">
											<span className="truncate text-sm font-medium">
												{item.title || item.role}
											</span>
											<span className="flex items-center gap-1 text-xs text-muted-foreground">
												{item.host}
												<VerifiedBadge verified={item.organizationVerified} />
											</span>
										</span>
										{remaining !== null && (
											<span className="border-l border-dashed pl-3 text-right text-xs">
												<span className="block font-display text-sm font-semibold">
													{remaining < 0 ? "Closed" : `${remaining}d`}
												</span>
												{remaining >= 0 && (
													<span className="text-muted-foreground">left</span>
												)}
											</span>
										)}
									</Link>
								);
							})}
						</div>
					)}
				</div>
			</section>

			<PartnerMarquee />

			<section aria-labelledby="audiences-title" className="border-y bg-card">
				<h2 id="audiences-title" className="sr-only">
					Who InternshipNode is for
				</h2>
				<div className="mx-auto grid max-w-7xl md:grid-cols-3 md:divide-x">
					<div className="flex flex-col gap-4 border-b px-4 py-10 last:border-b-0 md:border-b-0 md:px-8 md:first:pl-6">
						<h3 className="text-xl font-semibold">Students</h3>
						<p className="text-sm leading-relaxed text-muted-foreground">
							Find your next placement. Search current opportunities, prepare a
							CV, and keep your learning progress together.
						</p>
						<ul className="mt-auto flex flex-col gap-1.5">
							<li>
								<Link
									href="/internships"
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									Browse placements
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</Link>
							</li>
							<li>
								<AuthLink
									to={studentHref}
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									{studentAction}
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</AuthLink>
							</li>
						</ul>
					</div>
					<div className="flex flex-col gap-4 border-b px-4 py-10 last:border-b-0 md:border-b-0 md:px-8">
						<h3 className="text-xl font-semibold">Host organisations</h3>
						<p className="text-sm leading-relaxed text-muted-foreground">
							Offer meaningful experience. Explore the public host directory or
							learn how a verified organisation can support learners.
						</p>
						<ul className="mt-auto flex flex-col gap-1.5">
							<li>
								<Link
									href="/organizations"
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									Browse organisations
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</Link>
							</li>
							<li>
								<AuthLink
									to={hostHref}
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									{hostAction}
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</AuthLink>
							</li>
						</ul>
					</div>
					<div className="flex flex-col gap-4 border-b px-4 py-10 last:border-b-0 md:border-b-0 md:px-8">
						<h3 className="text-xl font-semibold">Institutions</h3>
						<p className="text-sm leading-relaxed text-muted-foreground">
							Coordinate with confidence. Browse public institution profiles and
							explore placement coordination workflows.
						</p>
						<ul className="mt-auto flex flex-col gap-1.5">
							<li>
								<Link
									href="/institutions"
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									Browse institutions
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</Link>
							</li>
							<li>
								<AuthLink
									to={institutionHref}
									className="group inline-flex items-center gap-1 text-sm font-medium"
								>
									{institutionAction}
									<ArrowUpRight
										className="size-3.5 text-muted-foreground transition-transform group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-foreground"
										aria-hidden
									/>
								</AuthLink>
							</li>
						</ul>
					</div>
				</div>
			</section>

			<section
				id="live-placements"
				className="mx-auto flex max-w-7xl scroll-mt-24 flex-col gap-8 px-4 py-20 md:px-6"
				aria-labelledby="live-title"
			>
				<SectionHeading
					eyebrow="Closing soon"
					title="Placements with deadlines in the next few weeks"
					href="/internships"
					linkLabel={
						published.length
							? `All ${published.length} placements`
							: "All placements"
					}
				/>
				<div className="flex flex-wrap items-end gap-3">
					<label className="min-w-40 flex-1 sm:flex-none">
						<span className="mb-1.5 block text-xs text-muted-foreground">
							Region
						</span>
						<select
							aria-label="Filter placements by region"
							value={regionFilter}
							onChange={(event) => setRegionFilter(event.target.value)}
							className={filterSelectClass}
						>
							<option value="">All regions</option>
							{regions.map((item) => (
								<option key={item} value={item}>
									{item}
								</option>
							))}
						</select>
					</label>
					<label className="min-w-40 flex-1 sm:flex-none">
						<span className="mb-1.5 block text-xs text-muted-foreground">
							Discipline
						</span>
						<select
							aria-label="Filter placements by discipline"
							value={disciplineFilter}
							onChange={(event) => setDisciplineFilter(event.target.value)}
							className={filterSelectClass}
						>
							<option value="">All disciplines</option>
							{disciplines.map((item) => (
								<option key={item} value={item}>
									{item}
								</option>
							))}
						</select>
					</label>
					<div
						className="flex gap-1 rounded-lg border bg-card p-1"
						role="tablist"
						aria-label="Sort placements"
					>
						<button
							type="button"
							role="tab"
							id="latest-placements-tab"
							aria-selected={view === "latest"}
							aria-controls="live-results"
							onClick={() => setView("latest")}
							className={cn(
								"rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
								view === "latest"
									? "bg-primary text-primary-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							Latest added
						</button>
						<button
							type="button"
							role="tab"
							id="closing-placements-tab"
							aria-selected={view === "closing"}
							aria-controls="live-results"
							onClick={() => setView("closing")}
							className={cn(
								"rounded-md px-3 py-1.5 text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-ring",
								view === "closing"
									? "bg-primary text-primary-foreground"
									: "text-muted-foreground hover:text-foreground",
							)}
						>
							Closing soon
						</button>
					</div>
					{hasFilters && (
						<Button
							type="button"
							variant="ghost"
							onClick={clearFilters}
							className="text-muted-foreground"
						>
							Clear filters
						</Button>
					)}
				</div>
				<p className="text-sm leading-relaxed text-muted-foreground">
					Only approved public listings are displayed. Search and filters work
					on the published records shown here.
				</p>

				<div
					id="live-results"
					role="tabpanel"
					aria-labelledby={
						view === "latest"
							? "latest-placements-tab"
							: "closing-placements-tab"
					}
					className="grid gap-4 lg:grid-cols-2"
				>
					{loading && (
						<p
							className="rounded-xl border border-dashed bg-card p-8 text-center text-sm text-muted-foreground lg:col-span-2"
							role="status"
						>
							Loading published placements…
						</p>
					)}
					{!loading && error && (
						<div
							className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-card p-8 text-center lg:col-span-2"
							role="alert"
						>
							<p className="max-w-xl text-sm text-destructive">{error}</p>
							<Button type="button" variant="outline" onClick={reload}>
								Try again
							</Button>
						</div>
					)}
					{!loading && !error && visiblePlacements.length === 0 && (
						<div className="flex flex-col items-center gap-4 rounded-xl border border-dashed bg-card p-8 text-center lg:col-span-2">
							<h3 className="text-lg font-semibold">
								No published placements match these filters yet.
							</h3>
							<p className="max-w-xl text-sm leading-relaxed text-muted-foreground">
								{hasFilters
									? "Try clearing the search or filters to see other published opportunities."
									: "Approved public placements will appear here when they are available."}
							</p>
							{hasFilters && (
								<Button type="button" variant="outline" onClick={clearFilters}>
									Browse all placements
								</Button>
							)}
							<Link
								href="/internships"
								className={cn(
									buttonVariants({ variant: "ghost" }),
									"text-muted-foreground",
								)}
							>
								Visit the placement directory
								<ArrowRight data-icon="inline-end" aria-hidden />
							</Link>
						</div>
					)}
					{!loading &&
						!error &&
						visiblePlacements.map((item) => {
							const remaining = daysLeft(item.applicationDeadline);
							const title = item.title || item.role;
							return (
								<article
									key={item.id}
									className="group relative flex flex-col overflow-hidden rounded-xl border bg-card transition-all hover:-translate-y-0.5 hover:border-foreground/25 hover:shadow-[0_8px_24px_-12px_oklch(0.24_0.02_260/0.25)] sm:flex-row"
								>
									<div className="flex flex-1 flex-col gap-4 p-5">
										<div className="flex items-start gap-3">
											<OrgMark
												initials={organisationInitials(item.host)}
												className="size-10"
											/>
											<div className="flex min-w-0 flex-1 flex-col">
												<div className="flex items-center gap-1.5">
													<span className="truncate text-sm text-muted-foreground">
														{item.host}
													</span>
													<VerifiedBadge verified={item.organizationVerified} />
												</div>
												<h3 className="text-lg font-semibold leading-snug">
													<Link
														href={`/internships/${item.id}`}
														className="outline-none after:absolute after:inset-0 focus-visible:underline"
													>
														{title}
													</Link>
												</h3>
											</div>
										</div>
										{(item.summary || item.description) && (
											<p className="line-clamp-2 text-sm leading-relaxed text-muted-foreground">
												{item.summary || item.description}
											</p>
										)}
										<ul
											className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground"
											aria-label={`Placement details for ${title}`}
										>
											{(item.town || item.district) && (
												<li className="flex items-center gap-1.5">
													<MapPin className="size-3.5" aria-hidden />
													{item.district || item.town}
												</li>
											)}
											{item.region && <li>{item.region}</li>}
											{item.discipline && <li>{item.discipline}</li>}
											{item.mode && <li>{item.mode}</li>}
											{(item.durationWeeks ?? item.weeks) != null && (item.durationWeeks ?? item.weeks) !== "" && (
												<li>{item.durationWeeks ?? item.weeks} weeks</li>
											)}
											{item.institution && <li>{item.institution}</li>}
											{item.years && <li>{item.years}</li>}
										</ul>
									</div>
									<div className="relative flex shrink-0 flex-row items-center justify-between gap-4 border-t border-dashed bg-muted/60 px-5 py-4 sm:w-48 sm:flex-col sm:items-start sm:justify-center sm:border-l sm:border-t-0">
										<span
											aria-hidden
											className="absolute -left-2 -top-2 size-4 rounded-full border bg-background sm:-left-2 sm:-top-2"
										/>
										<span
											aria-hidden
											className="absolute -right-2 -top-2 size-4 rounded-full border bg-background sm:-bottom-2 sm:-left-2 sm:-top-auto sm:right-auto"
										/>
										<div className="flex flex-col">
											<span className="text-xs text-muted-foreground">
												Closes {formatDate(item.applicationDeadline)}
											</span>
											{remaining !== null && (
												<span
													className={cn(
														"flex items-center gap-1.5 font-display text-base font-semibold",
														remaining >= 0 &&
															remaining <= 14 &&
															"text-destructive",
													)}
												>
													<Clock className="size-3.5" aria-hidden />
													{remaining < 0
														? "Closed"
														: `${remaining} ${remaining === 1 ? "day" : "days"} left`}
												</span>
											)}
										</div>
										{(Number.isFinite(item.slots) ||
											Boolean(item.stipendDisplay || item.stipend)) && (
											<div className="flex flex-col text-right sm:text-left">
												{Number.isFinite(item.slots) && (
													<span className="text-xs text-muted-foreground">
														{item.slots} {item.slots === 1 ? "place" : "places"}
													</span>
												)}
												{(item.stipendDisplay || item.stipend) && (
													<span className="text-sm font-medium leading-snug">
														{item.stipendDisplay ||
															item.stipend?.split(" · ")[0]}
													</span>
												)}
											</div>
										)}
									</div>
								</article>
							);
						})}
				</div>
			</section>

			<section className="home-photo-panel home-photo-panel--journey relative isolate w-full overflow-hidden text-primary-foreground">
				<div className="home-photo-panel__image absolute inset-0 z-0">
						<WebsiteImage
							fallbackSrc={collaboration480}
							fallbackSrcSet={collaborationSrcSet}
							fallbackLabel="Students collaborating on a laptop"
							fallbackAltText="Students collaborating on a laptop"
							fallbackPictureClassName="block size-full"
							sizes="100vw"
							className="home-panel-photo-image"
						/>
				</div>
				<div className="home-photo-panel__scrim home-photo-panel__scrim--journey pointer-events-none absolute inset-0 z-[1]" aria-hidden="true" />
				<div className="home-photo-panel__content relative z-10 mx-auto max-w-7xl px-4 py-20 md:px-6">
					<div className="flex max-w-5xl flex-col gap-10">
						<div className="flex flex-col gap-3">
							<p className="text-xs font-medium uppercase tracking-[0.14em] text-primary-foreground/60">
								How a placement moves
							</p>
							<h2 className="text-3xl font-semibold md:text-4xl">
								Every placement is reviewed before a student ever sees it.
							</h2>
						</div>
						<ol className="flex flex-col">
							{journeySteps.map((step, index) => (
								<li
									key={step.title}
									className="grid grid-cols-[2.5rem_1fr] gap-4 border-t border-primary-foreground/15 py-4 last:border-b"
								>
									<span className="font-display text-sm text-highlight">
										{String(index + 1).padStart(2, "0")}
									</span>
									<div className="flex flex-col gap-1 md:flex-row md:items-baseline md:gap-6">
										<span className="font-medium md:w-48 md:shrink-0">
											{step.title}
										</span>
										<span className="text-sm leading-relaxed text-primary-foreground/70">
											{step.detail}
										</span>
									</div>
								</li>
							))}
						</ol>
					</div>
				</div>
			</section>

			<section
				className="mx-auto flex max-w-7xl flex-col gap-10 px-4 py-20 md:px-6"
				aria-labelledby="directories-title"
			>
				<SectionHeading
					eyebrow="Host organisations"
					title="Meet the organisations behind placements"
					href="/organizations"
					linkLabel="Organisation directory"
				/>
				<ul
					className="grid gap-px overflow-hidden rounded-xl border bg-border sm:grid-cols-2"
					aria-labelledby="directories-title"
				>
					<li className="bg-card">
						<Link
							href="/organizations"
							className="flex h-full min-h-36 items-center gap-3 p-5 transition-colors hover:bg-muted/60"
						>
							<Building2
								className="size-8 shrink-0 text-verify-org"
								aria-hidden
							/>
							<span className="flex min-w-0 flex-col gap-1">
								<span className="font-medium">Host organisation profiles</span>
								<span className="text-sm text-muted-foreground">
									Browse public host profiles and verification status.
								</span>
								<span className="text-xs text-muted-foreground">
									Approved public directory
								</span>
							</span>
						</Link>
					</li>
					<li className="bg-card">
						<Link
							href="/institutions"
							className="flex h-full min-h-36 items-center gap-3 p-5 transition-colors hover:bg-muted/60"
						>
							<Landmark
								className="size-8 shrink-0 text-verify-inst"
								aria-hidden
							/>
							<span className="flex min-w-0 flex-col gap-1">
								<span className="font-medium">Educational institutions</span>
								<span className="text-sm text-muted-foreground">
									Find public institution profiles and approved placement
									information.
								</span>
								<span className="text-xs text-muted-foreground">
									Public institution directory
								</span>
							</span>
						</Link>
					</li>
				</ul>
			</section>

				<section
					className="home-photo-panel home-photo-panel--support relative isolate w-full overflow-hidden"
					aria-labelledby="support-desks-title"
				>
					<h2 id="support-desks-title" className="sr-only">
						InternshipNode support desks
					</h2>
					<div className="home-photo-panel__image absolute inset-0 z-0">
							<WebsiteImage
								fallbackSrc={workplace480}
								fallbackSrcSet={workplaceSrcSet}
								fallbackLabel="Colleagues planning a project"
								fallbackAltText="Colleagues planning a project"
								fallbackPictureClassName="block size-full"
								sizes="100vw"
								className="home-panel-photo-image"
							/>
					</div>
					<div className="home-photo-panel__scrim home-photo-panel__scrim--support pointer-events-none absolute inset-0 z-[1]" aria-hidden="true" />
					<div className="home-photo-panel__content relative z-10 mx-auto grid max-w-7xl gap-4 px-4 py-16 md:grid-cols-2 md:px-6 md:py-20">
							<Link
								href="/career-support"
								className="group flex h-full flex-col gap-4 rounded-xl border border-white/25 bg-black/55 p-7 text-white shadow-lg backdrop-blur-md transition-colors hover:bg-black/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
							>
								<div className="flex items-center justify-between gap-4">
									<h3 className="text-2xl font-semibold text-white">Career Support Desk</h3>
									<ArrowRight
										className="size-5 shrink-0 text-white transition-transform group-hover:translate-x-1"
										aria-hidden
									/>
								</div>
								<p className="max-w-xl text-sm leading-relaxed text-white/85">
								A careers adviser reviews your CV, helps you prepare for
								interviews, and supports your placement readiness.
							</p>
							<ul className="flex flex-wrap gap-2">
								{[
									"CV and cover letter review",
									"Mock interviews",
									"Placement readiness",
								].map((item) => (
									<li
										key={item}
										className="rounded-full border px-3 py-1 text-xs"
									>
										{item}
									</li>
								))}
							</ul>
						</Link>
							<Link
								href="/support/coursework"
								className="group flex h-full flex-col gap-4 rounded-xl border border-white/25 bg-black/55 p-7 text-white shadow-lg backdrop-blur-md transition-colors hover:bg-black/70 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-white"
							>
								<div className="flex items-center justify-between gap-4">
									<h3 className="text-2xl font-semibold text-white">
									Academic Support Desk
								</h3>
									<ArrowRight
										className="size-5 shrink-0 text-white transition-transform group-hover:translate-x-1"
									aria-hidden
								/>
							</div>
								<p className="max-w-xl text-sm leading-relaxed text-white/85">
								Review coursework, research proposal, dissertation, and
								internship report support options. Guidance is academic
								coaching; you write your own work.
							</p>
							<ul className="flex flex-wrap gap-2">
								{[
									"Coursework",
									"Research proposals",
									"Dissertations",
									"Internship reports",
								].map((item) => (
									<li
										key={item}
										className="rounded-full border px-3 py-1 text-xs"
									>
										{item}
									</li>
								))}
								</ul>
							</Link>
						</div>
				</section>

			{showNewsletter && (
				<section
					className="mx-auto max-w-7xl px-4 pb-4 md:px-6"
					aria-labelledby="newsletter-title"
				>
					<div className="rounded-2xl border bg-card p-6 md:p-8">
						<div className="flex flex-col gap-5">
							<div className="flex flex-col gap-2">
								<p className="text-xs font-medium uppercase tracking-[0.14em] text-muted-foreground">
									Weekly placement email
								</p>
								<h2
									id="newsletter-title"
									className="text-2xl font-semibold md:text-3xl"
								>
									Keep the next opportunity close.
								</h2>
								<p className="max-w-2xl text-sm leading-relaxed text-muted-foreground">
									Get occasional email updates about new placements. We’ll send
									a confirmation link first; emails start only after you
									confirm.
								</p>
							</div>
							<form
								className="flex flex-col gap-3 sm:flex-row sm:items-center"
								onSubmit={(event) => void subscribe(event)}
							>
								<input
									type="text"
									maxLength={160}
									value={subscriberName}
									onChange={(event) => setSubscriberName(event.target.value)}
									placeholder="Your name (optional)"
									aria-label="Name (optional)"
									className="h-11 min-w-0 rounded-md border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring sm:max-w-56"
								/>
								<input
									type="email"
									required
									value={email}
									onChange={(event) => setEmail(event.target.value)}
									placeholder="you@example.com"
									aria-label="Email address"
									className="h-11 min-w-0 flex-1 rounded-md border bg-card px-3 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
								/>
								<Button
									type="submit"
									size="lg"
									disabled={submitting}
									className="h-11 px-5"
								>
									{submitting ? "Saving…" : "Subscribe"}
								</Button>
							</form>
							{subscriptionMessage && (
								<p className="text-sm text-muted-foreground" role="status">
									{subscriptionMessage}
								</p>
							)}
						</div>
					</div>
				</section>
			)}
		</div>
	);
}
