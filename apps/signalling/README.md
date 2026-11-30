# Development call signalling

Node 22+, npm install, npm test, npm start. The relay binds to loopback by default and exposes GET /health and WebSocket /calls. For remote adult testers, deploy behind HTTPS/WSS with upgrade forwarding, configure CALL_ORIGINS as exact web app origins (for example https://aidilazharo.github.io), and keep the internal port private. No deployment is performed by this repository. Configure VITE_CALL_SIGNAL_URL at web build time or enter the WSS endpoint in Calls. Optional VITE_CALL_STUN_URL supplies a STUN server; without it, only host candidates are gathered. TURN is not yet supported.

Two fictional adult test accounts on separate browsers/devices: caller generates a private 256-bit room code, shares it privately with the intended receiver; both select matching media and roles, join the relay and wait for ready. Caller creates an offer; receiver explicitly accepts; caller applies answer. WebRTC carries media directly, not through the relay. Room code is a bearer capability, not identity verification; the server can see SDP, and a malicious relay or compromised code can impersonate a peer. Never log codes or SDP, never use real student data. Rooms are bounded, expire after 30 minutes and close when either participant disconnects. No call history, recording, notification or media relay.

Offline alternative: choose manual LAN mode, load the secure web app before disconnecting internet, exchange the complete offer/answer privately out of band. No external ICE service is configured in manual mode. Same-network reachability, local permissions and browser ICE/mDNS behavior determine success; Wi-Fi client isolation may prevent calls.

Production gate: verified account/device identity and authenticated signalling, authorization against age/guardian/institution/contact relationships, cryptographically bound peer identity, TURN with ephemeral credentials, abuse controls, reconnect and native Swift/Kotlin WebRTC, CallKit/PushKit and Android Telecom/FCM, local discovery, SFU classrooms, cross-device security and real hardware tests. Do not expose this development relay as a production student communication service.

## Games

The same development service exposes `/games` for private two-player chess, Tic-Tac-Toe and Schoolday World. Configure `VITE_GAME_SIGNAL_URL` or enter a WSS URL. Authoritative state is in memory and expires on disconnect or after 30 minutes. Adult fictional testers only. No verified accounts, public matchmaking, chat, wagering or persistent rewards. See docs/games.md.
