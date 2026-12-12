import { PortalBranding } from "./PortalBranding";
import { PortalIcon, type PortalIconName } from "./PortalIcon";

const portals: {
  title: string;
  description: string;
  href: string;
  icon: PortalIconName;
}[] = [
  {
    title: "Admin Portal",
    description: "Manage doctors, staff, users and clinic operations.",
    href: "/admin/login",
    icon: "shield",
  },
  {
    title: "Doctor Portal",
    description: "Consultations, clinical records and prescriptions.",
    href: "/login",
    icon: "stethoscope",
  },
  {
    title: "Staff Portal",
    description: "Reception, nursing and billing operations.",
    href: "/staff/login",
    icon: "users",
  },
];

function PortalSelection() {
  return (
    <main className="portal-selection">
      <PortalBranding />

      <section
        className="portal-workspaces"
        aria-labelledby="portal-workspaces-title"
      >
        <div className="portal-workspaces__secure">
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <rect x="5" y="10" width="14" height="11" rx="2" />
            <path d="M8 10V7a4 4 0 0 1 8 0v3m-4 5v2" />
          </svg>
          Secure access
        </div>

        <div className="portal-workspaces__content">
          <header className="portal-workspaces__heading">
            <span>WELCOME TO GBK HEALTHCARE</span>
            <h2 id="portal-workspaces-title">Select your portal</h2>
            <p>Access the workspace designed for your role.</p>
          </header>

          <nav
            className="portal-workspaces__cards"
            aria-label="Choose a portal"
          >
            {portals.map(({ title, description, href, icon }) => (
              <a className="portal-card" href={href} key={href}>
                <span className="portal-card__icon">
                  <PortalIcon name={icon} />
                </span>
                <div className="portal-card__copy">
                  <h3>{title}</h3>
                  <p>{description}</p>
                </div>
                <span className="portal-card__arrow" aria-hidden="true">
                  <svg viewBox="0 0 24 24">
                    <path d="M5 12h14m-6-6 6 6-6 6" />
                  </svg>
                </span>
              </a>
            ))}
          </nav>
        </div>

        <footer className="portal-workspaces__footer">
          <span>© 2026 GBK HealthCare</span>
          <span>Care, connected.</span>
        </footer>
      </section>
    </main>
  );
}

export default PortalSelection;
