/** Said after something the person will want to hear about, such as a saved search. */
export const USEFUL_ACT = "useful-act";
/** When the hint to install was last closed. */
export const INSTALL_LATER = "install-later";

export const usefulAct = () => dispatchEvent(new Event(USEFUL_ACT));
