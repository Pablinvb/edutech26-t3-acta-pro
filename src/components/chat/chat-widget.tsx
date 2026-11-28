/* eslint-disable @next/next/no-img-element */
"use client";

import React, {
  useState,
  useEffect,
  useId,
  useRef,
  useCallback,
} from "react";
import { useRouter } from "next/navigation";
import SockJS from "sockjs-client";

// @ts-expect-error Subpath de navegador de stompjs
import { Stomp } from "stompjs/lib/stomp.js";
import type { Client } from "stompjs";

import { Formik, Form, Field, ErrorMessage } from "formik";
import * as Yup from "yup";

import "./chat-widget.css";

const ACTA_BOT_ICON =
"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 44'><path d='M20 1.5 37 7.4v14.2c0 9.5-6.6 17.6-17 21-10.4-3.4-17-11.5-17-21V7.4z' fill='%2310203f' stroke='%231f6feb' stroke-width='2'/><circle cx='15' cy='18' r='2.5' fill='%237cb0ff'/><circle cx='25' cy='18' r='2.5' fill='%237cb0ff'/><path d='M14 26 Q20 31 26 26' stroke='%234d93ff' stroke-width='2' stroke-linecap='round' fill='none'/></svg>";

const ACTA_USER_ICON =
"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 40 40'><circle cx='20' cy='20' r='20' fill='%231657c2'/><circle cx='20' cy='15' r='7' fill='%23f2f6ff'/><path d='M8 34 C8 26 13 24 20 24 C27 24 32 26 32 34' fill='%23f2f6ff'/></svg>";

const APP_NAME = "Acta Pro";
const AUDIT_APP = { CREATE_BY: "ACTA_PRO_DASHBOARD" };

interface ChatWidgetProps {
  initialUserName?: string;
}

interface ChatMessage {
  id: string;
  text: string;
  role: "user" | "assistant";
  time: string;
}

interface LoginValues {
  email: string;
  password: string;
}

function getSocketUrl(): string {
  if (typeof window === "undefined") return "/ws";

  if (process.env.NEXT_PUBLIC_CHAT_WS_URL) {
    return process.env.NEXT_PUBLIC_CHAT_WS_URL;
  }

  const protocol =
  window.location.protocol === "https:" ? "https:" : "http:";

  return `${protocol}//${window.location.host}/ws`;
}

const validationSchema = Yup.object({
  email: Yup.string()
  .email("El correo no es válido")
  .required("El correo es obligatorio"),
                                    password: Yup.string()
                                    .matches(
                                      /^[a-zA-Z0-9-]*$/,
                                      "La contraseña no puede contener espacios",
                                    )
                                    .required("La contraseña es obligatoria")
                                    .min(6, "La contraseña debe contener al menos 6 caracteres"),
});

function initialValues(): LoginValues {
  return { email: "", password: "" };
}

export default function ChatWidget({
  initialUserName,
}: ChatWidgetProps) {
  const router = useRouter();

  const stompClientRef = useRef<Client | null>(null);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  const fallbackId = useId().replace(/:/g, "");

  const [messageId] = useState(`chat-${fallbackId}`);
  const [nickName, setNickName] = useState(
    initialUserName || "usuario",
  );

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [isOpen, setIsOpen] = useState(false);
  const [isConnected, setIsConnected] = useState(false);
  const [isTyping, setIsTyping] = useState(false);
  const [showLogin, setShowLogin] = useState(false);

  const addMessage = useCallback(
    (text: string, role: "user" | "assistant") => {
      setMessages((previous) => [
        ...previous,
        {
          id: `${Date.now()}-${Math.random()}`,
                  text,
                  role,
                  time: new Date().toLocaleTimeString("es-EC", {
                    hour: "2-digit",
                    minute: "2-digit",
                  }),
        },
      ]);
    },
    [],
  );

  // Mantener el desplazamiento al último mensaje.
  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({
      behavior: "smooth",
      block: "end",
    });
  }, [messages, isTyping, showLogin]);

  // Conexión STOMP / SockJS.
  useEffect(() => {
    let client: Client | null = null;
    let mounted = true;

    try {
      const socket = new SockJS(getSocketUrl());

      client = Stomp.over(socket);
      if (client) {
        client.debug = () => {};

        stompClientRef.current = client;

        client.connect(
          {},
          () => {
            if (!mounted) return;

            setIsConnected(true);

            client?.subscribe("/topic/messages", (message) => {
              if (!mounted) return;

              try {
                const received = JSON.parse(message.body);

                const response =
                  received.response ||
                  received.text ||
                  received.message ||
                  message.body;

                setIsTyping(false);
                addMessage(String(response), "assistant");
              } catch {
                setIsTyping(false);
                addMessage(message.body, "assistant");
              }
            });
          },
          (error) => {
            if (!mounted) return;

            setIsConnected(false);

            console.warn(
              "[ChatWidget] Error de conexión STOMP:",
              error,
            );
          },
        );
      }
    } catch (error) {
      console.warn(
        "[ChatWidget] No fue posible inicializar SockJS:",
        error,
      );
    }

    return () => {
      mounted = false;
      setIsConnected(false);

      if (client) {
        try {
          if (client.connected) {
            client.disconnect(() => {});
          }
        } catch {
          // Evitar errores durante el desmontaje.
        }
      }

      stompClientRef.current = null;
    };
  }, [addMessage]);

  // Inicio de sesión.
  const handleLoginSubmit = async (values: LoginValues) => {
    if (!values.email || !values.password) return;

    const username = values.email.split("@")[0] || "usuario";

    setNickName(username);
    setShowLogin(false);

    addMessage(
      `Hola, bienvenido ${username}.`,
      "assistant",
    );
  };

  // Cierre de sesión.
  const onLogout = () => {
    setNickName("usuario");
    setShowLogin(false);

    addMessage("Hasta pronto. Serás redirigido al inicio de sesión.", "assistant");

    router.push("/login");
  };

  // Procesamiento de mensajes.
  const handleNewUserMessage = (rawMessage: string) => {
    const newMessage = rawMessage.trim();

    if (!newMessage || isTyping) return;

    addMessage(newMessage, "user");

    if (newMessage === "/login") {
      addMessage(
        "Por favor, ingresa tus credenciales a continuación.",
        "assistant",
      );

      setShowLogin(true);
      return;
    }

    if (newMessage === "/logout") {
      onLogout();
      return;
    }

    const chatMessage = {
      id: messageId,
      displayName: nickName,
      text: newMessage,
      assistantName: APP_NAME,
      createdBy: AUDIT_APP.CREATE_BY,
    };

    setIsTyping(true);

    const client = stompClientRef.current;

    if (client?.connected) {
      try {
        client.send(
          "/app/chat",
          {},
          JSON.stringify(chatMessage),
        );
      } catch (error) {
        console.error("[ChatWidget] Error enviando mensaje:", error);
        setIsTyping(false);
        addMessage(
          "No fue posible enviar el mensaje. Inténtalo nuevamente.",
          "assistant",
        );
      }
    } else {
      // Respuesta de respaldo cuando no existe conexión.
      window.setTimeout(() => {
        setIsTyping(false);

        addMessage(
          `Hola ${nickName}, recibí tu mensaje: "${newMessage}". El asistente de Acta Pro está listo para ayudarte.`,
          "assistant",
        );
      }, 600);
    }
  };

  const handleSend = () => {
    if (!inputMessage.trim() || isTyping) return;

    handleNewUserMessage(inputMessage);
    setInputMessage("");
  };

  const handleKeyDown = (
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      handleSend();
    }
  };

  return (
    <div className="acta-chat-widget-root">

    {/* Ventana de conversación */}
    {isOpen && (
      <section
      className="acta-chat-window"
      aria-label="Asistente virtual Acta Pro"
      >
      {/* Encabezado */}
      <header className="acta-chat-header">
      <div className="acta-chat-header-info">
      <div className="acta-chat-avatar">
      <img src={ACTA_BOT_ICON} alt="Acta Pro" />
      <span
      className={`acta-chat-status ${
        isConnected ? "connected" : "disconnected"
      }`}
      />
      </div>

      <div>
      <h2>Asistente Virtual</h2>
      <p>
      {isConnected
        ? "En línea · Acta Pro"
        : "Modo de conexión local"}
        </p>
        </div>
        </div>

        <button
        type="button"
        className="acta-chat-close"
        onClick={() => setIsOpen(false)}
        aria-label="Cerrar chat"
        >
        ×
        </button>
        </header>

        {/* Mensajes */}
        <div className="acta-chat-messages">
        {messages.length === 0 && (
          <div className="acta-chat-welcome">
          <img src={ACTA_BOT_ICON} alt="" />

          <h3>¡Hola! 👋</h3>

          <p>
          Soy el asistente virtual de Acta Pro.
          ¿En qué puedo ayudarte?
          </p>

          <div className="acta-chat-suggestions">
          <button
          type="button"
          onClick={() =>
            handleNewUserMessage("Necesito ayuda")
          }
          >
          Necesito ayuda
          </button>

          <button
          type="button"
          onClick={() =>
            handleNewUserMessage("/login")
          }
          >
          Iniciar sesión
          </button>
          </div>
          </div>
        )}

        {messages.map((message) => (
          <div
          key={message.id}
          className={`acta-chat-message ${
            message.role === "user"
            ? "user-message"
            : "assistant-message"
          }`}
          >
          {message.role === "assistant" && (
            <img
            className="acta-chat-message-avatar"
            src={ACTA_BOT_ICON}
            alt="Asistente"
            />
          )}

          <div className="acta-chat-message-content">
          <div className="acta-chat-bubble">
          {message.text}
          </div>

          <span className="acta-chat-time">
          {message.time}
          </span>
          </div>

          {message.role === "user" && (
            <img
            className="acta-chat-message-avatar"
            src={ACTA_USER_ICON}
            alt="Usuario"
            />
          )}
          </div>
        ))}

        {/* Formulario de inicio de sesión */}
        {showLogin && (
          <div className="acta-chat-login">
          <Formik
          initialValues={initialValues()}
          validationSchema={validationSchema}
          onSubmit={handleLoginSubmit}
          >
          {({ isSubmitting }) => (
            <Form>
            <h3>Iniciar sesión</h3>

            <label htmlFor="chat-email">
            Correo institucional
            </label>

            <Field
            id="chat-email"
            type="email"
            name="email"
            placeholder="usuario@institucion.edu.ec"
            />

            <ErrorMessage
            name="email"
            component="div"
            className="acta-chat-form-error"
            />

            <label htmlFor="chat-password">
            Contraseña
            </label>

            <Field
            id="chat-password"
            type="password"
            name="password"
            placeholder="Ingresa tu contraseña"
            />

            <ErrorMessage
            name="password"
            component="div"
            className="acta-chat-form-error"
            />

            <button
            type="submit"
            disabled={isSubmitting}
            >
            Iniciar sesión
            </button>

            <button
            type="button"
            className="acta-chat-cancel"
            onClick={() => setShowLogin(false)}
            >
            Cancelar
            </button>
            </Form>
          )}
          </Formik>
          </div>
        )}

        {/* Indicador de escritura */}
        {isTyping && (
          <div className="acta-chat-typing">
          <span />
          <span />
          <span />
          </div>
        )}

        <div ref={messagesEndRef} />
        </div>

        {/* Entrada de mensajes */}
        <footer className="acta-chat-footer">
        <textarea
        value={inputMessage}
        onChange={(event) =>
          setInputMessage(event.target.value)
        }
        onKeyDown={handleKeyDown}
        placeholder="Escribe tu mensaje..."
        rows={1}
        aria-label="Escribir mensaje"
        disabled={isTyping}
        />

        <button
        type="button"
        onClick={handleSend}
        disabled={!inputMessage.trim() || isTyping}
        aria-label="Enviar mensaje"
        title="Enviar mensaje"
        >
        <svg
        viewBox="0 0 24 24"
        width="22"
        height="22"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        >
        <path d="M22 2 11 13" />
        <path d="m22 2-7 20-4-9-9-4Z" />
        </svg>
        </button>
        </footer>

        <div className="acta-chat-powered">
        Impulsado por Acta Pro
        </div>
        </section>
    )}

    {/* Botón flotante */}
    <button
    type="button"
    className={`acta-chat-toggle ${
      isOpen ? "chat-open" : ""
    }`}
    onClick={() => setIsOpen((previous) => !previous)}
    aria-label={isOpen ? "Cerrar asistente" : "Abrir asistente"}
    aria-expanded={isOpen}
    >
    {isOpen ? (
      <span className="acta-chat-toggle-close">×</span>
    ) : (
      <>
      <img src={ACTA_BOT_ICON} alt="" />
      <span className="acta-chat-toggle-dot" />
      </>
    )}
    </button>
    </div>
  );
}

