import ui from "@/components/ui.module.css";
import { day, money } from "@/lib/format";
import { pick } from "@/lib/pick";
import type { Language } from "@/lib/site";
import { roomName } from "@/lib/text";
import styles from "./property.module.css";
import type { ShownSeller } from "./shown";

/** The rooms of a PG in place of one price: each kind with a bed's price, deposit and free beds. */
export function Beds({ seller, lang }: { seller: ShownSeller; lang: Language }) {
  const t = pick(lang);
  return (
    <div className={styles.terms}>
      <p className={styles.amount}>
        {seller.pricePaise === null ? t("Not given", "नहीं बताया") : money(seller.pricePaise, lang, true)}
        <span>{t(" a bed, for a month", " प्रति बेड, एक महीने का")}</span>
      </p>
      <ul className={ui.items}>
        {(seller.rooms ?? []).map((room) => (
          <li key={room.sharing}>
            <strong>{roomName(lang, room.sharing)}</strong>
            <p>
              {t(
                `${money(room.pricePaise, lang, true)} a bed. Deposit ${money(room.depositPaise, lang, true)}.`,
                `${money(room.pricePaise, lang, true)} प्रति बेड। जमा राशि ${money(room.depositPaise, lang, true)}।`,
              )}{" "}
              {room.freeBeds
                ? t(`${room.freeBeds} ${room.freeBeds === 1 ? "bed" : "beds"} free`, `${room.freeBeds} बेड खाली`)
                : t("No bed free", "कोई बेड खाली नहीं")}
            </p>
          </li>
        ))}
      </ul>
      <p>
        {seller.noticePeriodDays !== null &&
          t(
            `Notice before leaving: ${seller.noticePeriodDays} days. `,
            `छोड़ने से पहले नोटिस: ${seller.noticePeriodDays} दिन। `,
          )}
        {seller.availableFrom && `${t("Available from", "कब से")} ${day(seller.availableFrom, lang)}`}
      </p>
      <p className={ui.help}>
        {t(`Updated ${day(seller.updatedAt, lang)}`, `बदला गया ${day(seller.updatedAt, lang)}`)}
      </p>
    </div>
  );
}
