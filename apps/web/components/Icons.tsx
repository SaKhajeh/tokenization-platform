/* 24px line icons (stroke = currentColor). Decorative: the nav label carries the meaning. */
const P = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
export const IconHome = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M4 10.5 12 4l8 6.5V20a1 1 0 0 1-1 1h-5v-6h-4v6H5a1 1 0 0 1-1-1z" /></svg>;
export const IconCase = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" /><path {...P} d="M14 3v5h5M9 13h6M9 17h4" /></svg>;
export const IconWallet = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1z" /><path {...P} d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h2" /></svg>;
export const IconMore = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M5 12h.01M12 12h.01M19 12h.01" strokeWidth={3} /></svg>;
export const IconFacility = () => <svg viewBox="0 0 24 24" aria-hidden="true"><ellipse {...P} cx="12" cy="6" rx="7" ry="3" /><path {...P} d="M5 6v6c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12v6c0 1.7 3.1 3 7 3s7-1.3 7-3v-6" /></svg>;
export const IconGuarantee = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M12 3l7 3v5c0 4.5-3 8.4-7 10-4-1.6-7-5.5-7-10V6z" /><path {...P} d="M9 12l2 2 4-4" /></svg>;
export const IconInvest = () => <svg viewBox="0 0 24 24" aria-hidden="true"><path {...P} d="M4 17l5-5 4 4 7-7M15 9h5v5" /></svg>;
export const IconConsult = () => <svg viewBox="0 0 24 24" aria-hidden="true"><circle {...P} cx="12" cy="12" r="9" /><path {...P} d="M15.5 8.5l-2 5-5 2 2-5z" /></svg>;
export const IconChevron = () => <svg viewBox="0 0 24 24" aria-hidden="true" className="chev"><path {...P} d="M15 6l-6 6 6 6" /></svg>;
