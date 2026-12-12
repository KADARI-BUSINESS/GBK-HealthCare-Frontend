import { useId } from "react";
import { PortalIcon } from "./PortalIcon";
import careNetwork from "./care-network.svg";
import "./PortalSelection.css";

export function PortalBranding({ signIn = false }: { signIn?: boolean }) {
  const headingId = useId();
  const waveId = useId();
  const Heading = signIn ? "h2" : "h1";

  return (
    <section className="portal-branding" aria-labelledby={headingId}>
      <svg className="portal-branding__waves" viewBox="0 0 1000 1000" preserveAspectRatio="none" aria-hidden="true">
        <defs>
          <linearGradient id={waveId} x2="1" y2="1">
            <stop stopColor="#8260d9" stopOpacity=".04" />
            <stop offset=".54" stopColor="#9f72ff" stopOpacity=".28" />
            <stop offset="1" stopColor="#56328e" stopOpacity=".08" />
          </linearGradient>
        </defs>
        <path fill={`url(#${waveId})`} d="M0 0h1000v92C774 175 608 46 410 84 239 116 122 172 0 95Z" />
        <path fill={`url(#${waveId})`} d="M0 896c182 46 305 23 486-64s361-119 514-55v223H0Z" />
        <g fill="none" stroke="#b896ff" strokeOpacity=".18" vectorEffect="non-scaling-stroke">
          <path d="M0 67c157 105 319-16 505-16s306 83 495 13M0 78c168 108 326-17 513-16s311 85 487 14" />
          <path d="M0 928c181 55 329-6 491-82s331-105 509-61M0 945c203 36 356-17 519-94s314-91 481-52M0 962c204 33 362-18 536-93s317-82 464-49" />
        </g>
      </svg>
      <header className="portal-branding__header">
        <a className="portal-brand" href="/" aria-label="GBK HealthCare home">
          <span className="portal-brand__mark" aria-hidden="true">
            <svg viewBox="0 0 32 32" fill="none">
              <path d="M13 5h6v8h8v6h-8v8h-6v-8H5v-6h8V5Z" fill="currentColor" />
              <circle cx="16" cy="16" r="14" stroke="currentColor" strokeOpacity=".24" />
            </svg>
          </span>
          <span>
            <strong>GBK <em>HealthCare</em></strong>
            <small>CLINICAL MANAGEMENT</small>
          </span>
        </a>
        <p>Connected care. Better outcomes.</p>
      </header>

      <div className="portal-hero">
        <div className="portal-hero__copy">
          {!signIn && <span className="portal-hero__label">CLINICAL WORKSPACE</span>}
          <Heading className="portal-hero__title" id={headingId}>Better care.<br /><span>Together.</span></Heading>
          <p>One connected workspace for your entire clinical team — from registration to consultation, care and follow-up.</p>
        </div>
        <img className="portal-hero__art" src={careNetwork} alt="" width="480" height="480" />
      </div>

      <ul className="portal-highlights">
        <li>
          <svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4m-6 4v-4h12v4"/></svg>
          Unified Workflows
        </li>
        <li><PortalIcon name="shield" />Role-based Access</li>
        <li>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M20.8 5.6a5 5 0 0 0-7 0L12 7.4l-1.8-1.8a5 5 0 0 0-7 7L12 21l8.8-8.4a5 5 0 0 0 0-7Z"/><path d="M4 12h4l2-3 2 6 2-3h6"/></svg>
          {signIn ? "Connected Care" : "Faster, Safer Care"}
        </li>
      </ul>
    </section>
  );
}
