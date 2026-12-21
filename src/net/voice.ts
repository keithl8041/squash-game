/**
 * Voice chat for private rooms: audio goes straight between the two
 * browsers (WebRTC); the room only passes the setup messages. The mic starts
 * off; the other player's voice plays as soon as they turn theirs on.
 *
 * There's no relay (TURN) server, so a few network pairs that block direct
 * connections can't talk: the state then says 'failed'.
 */
type Signal = { sdp: RTCSessionDescriptionInit } | { ice: RTCIceCandidateInit } | { mic: boolean };

const ICE_SERVERS: RTCIceServer[] = [{ urls: 'stun:stun.cloudflare.com:3478' }];

export class VoiceChat {
  /** 'off': not supported here. */
  state: 'connecting' | 'connected' | 'failed' | 'off' = 'connecting';
  micOn = false;
  /** The other player has their mic on. */
  theirMic = false;
  /** Microphone permission refused or no mic. */
  micBlocked = false;
  private pc: RTCPeerConnection | null = null;
  private sender: RTCRtpSender | null = null;
  private stream: MediaStream | null = null;
  private audio: HTMLAudioElement | null = null;
  private pendingIce: RTCIceCandidateInit[] = [];

  /** `offerer`: one side (the host) makes the offer; the other answers. */
  constructor(
    private send: (d: Signal) => void,
    private offerer: boolean,
  ) {
    if (typeof RTCPeerConnection === 'undefined' || typeof navigator === 'undefined' || !navigator.mediaDevices) {
      this.state = 'off';
      return;
    }
    const pc = new RTCPeerConnection({ iceServers: ICE_SERVERS });
    this.pc = pc;
    // One audio channel each way, set up now so the mic can switch on and off without renegotiating.
    this.sender = pc.addTransceiver('audio', { direction: 'sendrecv' }).sender;
    pc.addEventListener('track', (e) => {
      this.audio ??= new Audio();
      this.audio.srcObject = e.streams[0] ?? new MediaStream([e.track]);
      void this.audio.play().catch(() => {});
    });
    pc.addEventListener('icecandidate', (e) => {
      if (e.candidate) this.send({ ice: e.candidate.toJSON() });
    });
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'connected') this.state = 'connected';
      else if (pc.connectionState === 'failed') this.state = 'failed';
    });
    if (offerer) {
      pc.addEventListener('negotiationneeded', async () => {
        try {
          await pc.setLocalDescription(await pc.createOffer());
          this.send({ sdp: pc.localDescription!.toJSON() });
        } catch {
          this.state = 'failed';
        }
      });
    }
  }

  /** A setup message from the other player. */
  async onSignal(d: unknown): Promise<void> {
    const pc = this.pc;
    if (!pc || typeof d !== 'object' || d === null) return;
    const s = d as Partial<{ sdp: RTCSessionDescriptionInit; ice: RTCIceCandidateInit; mic: boolean }>;
    try {
      if (typeof s.mic === 'boolean') this.theirMic = s.mic;
      else if (s.sdp) {
        await pc.setRemoteDescription(s.sdp);
        for (const c of this.pendingIce.splice(0)) await pc.addIceCandidate(c);
        if (s.sdp.type === 'offer' && !this.offerer) {
          await pc.setLocalDescription(await pc.createAnswer());
          this.send({ sdp: pc.localDescription!.toJSON() });
        }
      } else if (s.ice) {
        if (pc.remoteDescription) await pc.addIceCandidate(s.ice);
        else this.pendingIce.push(s.ice);
      }
    } catch {
      this.state = 'failed';
    }
  }

  /** Mic on or off (asks for permission the first time). */
  async toggleMic(): Promise<void> {
    if (!this.sender) return;
    if (this.micOn) {
      this.micOn = false;
      await this.sender.replaceTrack(null);
      this.stream?.getTracks().forEach((t) => t.stop());
      this.stream = null;
    } else {
      try {
        // Echo cancellation keeps the game's own sounds out of the mic.
        this.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        await this.sender.replaceTrack(this.stream.getAudioTracks()[0]);
        this.micOn = true;
        this.micBlocked = false;
      } catch {
        this.micBlocked = true;
      }
    }
    this.send({ mic: this.micOn });
  }

  close(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.pc?.close();
    if (this.audio) this.audio.srcObject = null;
  }
}
