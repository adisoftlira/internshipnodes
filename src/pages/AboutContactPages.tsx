import { Link } from 'react-router-dom';
import { Card, PageHeading } from '../components/ui';
import { SitePageBody } from '../components/SitePageBody';
import { useSitePage } from '../lib/siteContent';

export function AboutPage() {
  const { page } = useSitePage('about');
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow} title={page.title} description={page.description} /><Card className="stack"><SitePageBody content={page.body ?? ''} /></Card></div>;
}

export function ContactPage() {
  const { page } = useSitePage('contact');
  return <div className="policy-page"><PageHeading eyebrow={page.eyebrow} title={page.title} description={page.description} /><Card className="stack"><SitePageBody content={page.body ?? ''} /><div><Link className="button button--primary" to="/resources#connect-heading">Send an enquiry</Link></div></Card></div>;
}
