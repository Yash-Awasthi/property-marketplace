import styles from "./bones.module.css";

/** The place of a map until its program is there. Without scripts no map comes, and it takes no room. */
export const MapGround = () => <div className={styles.frame} aria-hidden="true" />;

/** The shape of what is on its way, as high as it will be, so that nothing jumps when it comes. */
export const Bones = () => (
  <div className={styles.bones} aria-hidden="true">
    <span className={styles.title} />
    <span className={styles.row} />
    <span className={styles.row} />
    <span className={styles.row} />
  </div>
);
