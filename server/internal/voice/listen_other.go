//go:build !linux

package voice

import "net"

func listen(address string) ([]net.PacketConn, error) {
	listener, err := net.ListenPacket("udp4", address)
	if err != nil {
		return nil, err
	}
	tune(listener)
	return []net.PacketConn{listener}, nil
}
