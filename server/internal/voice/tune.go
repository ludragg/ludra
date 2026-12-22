package voice

import "net"

func tune(listener net.PacketConn) {
	if udp, ok := listener.(*net.UDPConn); ok {
		udp.SetReadBuffer(socketBuffer)
		udp.SetWriteBuffer(socketBuffer)
	}
}
