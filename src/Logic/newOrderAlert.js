// Website se naya order aate hi manager ko khabar deta hai:
// screen par toast, beep ki awaz, aur browser notification (agar allowed ho).
// POS orders par alert nahi bajta, woh manager khud lagata hai.
import { useEffect, useRef, useState } from "react";
import { supabase } from "../supabas.js";

function playBeep() {
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const ctx = new Ctx();
    [0, 0.35, 0.7].forEach((delay) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.value = 0.15;
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + delay);
      osc.stop(ctx.currentTime + delay + 0.25);
    });
  } catch {
    // Awaz na baje to bhi toast nazar ayega
  }
}

export default function useNewOrderAlert() {
  const [alerts, setAlerts] = useState([]);
  const seenRef = useRef(new Set());

  useEffect(() => {
    // Browser notification ki ijazat pehle click par maango
    const askPermission = () => {
      if ("Notification" in window && Notification.permission === "default") {
        Notification.requestPermission().catch(() => {});
      }
    };
    window.addEventListener("click", askPermission, { once: true });

    const channel = supabase
      .channel("manager-new-website-orders")
      .on(
        "postgres_changes",
        { event: "INSERT", schema: "public", table: "orders" },
        (payload) => {
          const order = payload.new || {};
          // Sirf website orders: POS orders ka customer_title "POS" hota hai
          if (order.customer_title === "POS") return;
          if (seenRef.current.has(order.id)) return;
          seenRef.current.add(order.id);

          const alert = {
            id: order.id,
            name: order.customer_name || "Guest",
            total: order.total,
          };
          setAlerts((prev) => [alert, ...prev].slice(0, 5));
          playBeep();

          if ("Notification" in window && Notification.permission === "granted") {
            new Notification("New website order!", {
              body: `Order #${order.id} · ${alert.name} · Rs. ${order.total}`,
            });
          }
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("click", askPermission);
      supabase.removeChannel(channel);
    };
  }, []);

  const dismiss = (id) =>
    setAlerts((prev) => prev.filter((a) => a.id !== id));

  return { alerts, dismiss };
}
